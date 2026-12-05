const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

const ROLE = '10000000000000001';
const mkProduct = (db, guild, o = {}) => db.createShopProduct(guild, { name: 'p', price: 5, currency_label: 'USD', reward_type: 'manual', enabled: true, stock: 1, ...o });
const order = (db, guild, productId, buyer = 'u1') => db.createShopOrderIfAvailable(guild, { product: db.getShopProduct(productId, guild), buyerUserId: buyer, ticketId: null, channelId: null });

describe('حجز المخزون (قاعدة بيانات)', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('آخر وحدة: الطلب الأول ينجح والثاني يُرفض (null) — بلا بيع زائد', () => {
    const id = mkProduct(db, 'gA', { stock: 1 });
    expect(order(db, 'gA', id, 'u1')).toEqual(expect.any(Number));
    expect(order(db, 'gA', id, 'u2')).toBeNull();
    expect(db.getShopProductAvailability(id, 'gA')).toBe(0);
    expect(db.getShopOrders('gA')).toHaveLength(1);
  });
  test('إلغاء الطلب المعلّق يحرر الحجز فوراً', () => {
    const id = mkProduct(db, 'gA', { stock: 1 });
    const o = order(db, 'gA', id);
    expect(db.cancelShopOrder(o, 'gA')).toBe(true);
    expect(db.getShopProductAvailability(id, 'gA')).toBe(1);
    expect(order(db, 'gA', id, 'u2')).not.toBeNull();
  });
  test('طلب معلّق أقدم من 48 ساعة لا يحجز', () => {
    const id = mkProduct(db, 'gA', { stock: 1 });
    const o = order(db, 'gA', id);
    db.db.prepare("UPDATE shop_orders SET created_at = datetime('now','localtime','-49 hours') WHERE id = ?").run(o);
    expect(db.getShopProductAvailability(id, 'gA')).toBe(1);
  });
  test('غير محدود (stock NULL) دائماً متاح؛ وحجوزات سيرفر آخر لا تؤثر', () => {
    const unl = mkProduct(db, 'gA', { stock: null });
    for (let i = 0; i < 5; i++) expect(order(db, 'gA', unl, 'u' + i)).not.toBeNull();
    expect(db.getShopProductAvailability(unl, 'gA')).toBeNull();
    const a = mkProduct(db, 'gA', { stock: 1 });
    const b = mkProduct(db, 'gB', { stock: 1 });
    order(db, 'gA', a);
    expect(db.getShopProductAvailability(b, 'gB')).toBe(1);
    expect(db.getShopProductAvailability(a, 'gB')).toBeNull(); // منتج ليس لهذا السيرفر
  });
  test('decrement يرجع false عند النفاد (بيع زائد) ولا ينزل تحت الصفر', () => {
    const id = mkProduct(db, 'gA', { stock: 1 });
    expect(db.decrementShopProductStock(id, 'gA')).toBe(true);
    expect(db.decrementShopProductStock(id, 'gA')).toBe(false);
    expect(db.getShopProduct(id, 'gA').stock).toBe(0);
  });
  test('تأكيد طلب بعد نفاد المخزون: يُؤكَّد ويصدر تنبيه بيع زائد للوحة', async () => {
    const { confirmAndFulfillOrderViaRest } = require('../dashboard/services/shopFulfillment');
    const id = mkProduct(db, 'gA', { stock: 1 });
    const o = order(db, 'gA', id);
    db.db.prepare('UPDATE shop_products SET stock = 0 WHERE id = ?').run(id); // تعديل يدوي للمخزون قبل التأكيد
    const r = await confirmAndFulfillOrderViaRest(db, { sendChannelMessage: jest.fn(), addGuildMemberRole: jest.fn() }, 'gA', o, 'staff');
    expect(r.ok).toBe(true);
    const events = db.db.prepare("SELECT event_type FROM notification_queue WHERE guild_id='gA'").all().map(e => e.event_type);
    expect(events).toEqual(expect.arrayContaining(['shop_oversold', 'shop_sale']));
  });
});

describe('/admin/shop: تحقق المدخلات + تصفية + CSV (HTTP)', () => {
  let db, tmpPath, app, setFlash, roles;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    setFlash = jest.fn();
    roles = [{ id: ROLE, managed: false }, { id: '10000000000000009', managed: true }];
    const discordApi = { getGuildRoles: jest.fn(async () => { if (roles === null) throw new Error('down'); return roles; }) };
    app = await startTestApp(require('../dashboard/routes/admin/shop'), { db, setFlash, discordApi }, { guildId: 'guildA' });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });
  const post = (p, body) => fetch(app.baseUrl + p, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const base = { name: 'x', price: '5', currency_label: 'USD', reward_type: 'manual' };

  test.each([
    ['مخزون غير رقمي (كان يُخزَّن NULL = غير محدود)', { stock: 'abc' }],
    ['مخزون سالب', { stock: '-3' }],
    ['مخزون ضخم', { stock: '99999999' }],
    ['سعر ضخم', { price: '99999999' }],
    ['اسم طويل', { name: 'n'.repeat(101) }],
    ['وصف طويل', { description: 'd'.repeat(501) }],
    ['رتبة بلا معرّف', { reward_type: 'add_role', reward_role_id: '' }],
    ['رتبة معرّف خاطئ', { reward_type: 'add_role', reward_role_id: 'abc' }],
    ['رتبة ليست بالسيرفر', { reward_type: 'add_role', reward_role_id: '19999999999999999' }],
    ['رتبة تديرها بوت', { reward_type: 'add_role', reward_role_id: '10000000000000009' }],
  ])('رفض: %s', async (_n, extra) => {
    await post('/admin/shop/create', { ...base, ...extra });
    expect(db.getShopProducts('guildA')).toHaveLength(0);
    expect(setFlash.mock.calls[0][1]).toBe('error');
  });
  test('رتبة صالحة + مخزون صالح + فاضي يُقبلان', async () => {
    await post('/admin/shop/create', { ...base, reward_type: 'add_role', reward_role_id: ROLE, stock: '3' });
    await post('/admin/shop/create', { ...base, name: 'y', stock: '' });
    const [a, b] = db.getShopProducts('guildA');
    expect(a.stock).toBe(3); expect(a.reward_role_id).toBe(ROLE);
    expect(b.stock).toBeNull();
  });
  test('تعذّر التحقق من الرتبة (ديسكورد): يفشل مغلقاً', async () => {
    roles = null;
    await post('/admin/shop/create', { ...base, reward_type: 'add_role', reward_role_id: ROLE });
    expect(db.getShopProducts('guildA')).toHaveLength(0);
  });
  test('التحديث يتحقق بنفس القواعد ولا يغيّر المنتج عند الرفض', async () => {
    const id = mkProduct(db, 'guildA', { stock: 2 });
    await post(`/admin/shop/${id}/update`, { ...base, stock: 'zzz' });
    expect(db.getShopProduct(id, 'guildA').stock).toBe(2);
  });
  test('CSV: طلبات السيرفر الحالي فقط، حقن الصيغ معطّل، والفلتر بالحالة', async () => {
    const p = mkProduct(db, 'guildA', { stock: null, name: '=HYPERLINK("http://x")' });
    const q = mkProduct(db, 'guildB', { stock: null, name: 'secretB' });
    const o1 = order(db, 'guildA', p, 'buyer1'); order(db, 'guildA', p, 'buyer2'); order(db, 'guildB', q, 'buyerB');
    db.confirmShopOrder(o1, 'guildA', 'staff');
    const all = await (await fetch(app.baseUrl + '/admin/shop/orders.csv')).text();
    expect(all).toContain("'=HYPERLINK");
    expect(all).not.toContain('secretB');
    expect(all).not.toContain('buyerB');
    expect(all.trim().split('\n')).toHaveLength(3);
    const confirmed = await (await fetch(app.baseUrl + '/admin/shop/orders.csv?status=confirmed')).text();
    expect(confirmed.trim().split('\n')).toHaveLength(2);
    const bogus = await (await fetch(app.baseUrl + '/admin/shop/orders.csv?status=zzz')).text();
    expect(bogus.trim().split('\n')).toHaveLength(3); // حالة غير معروفة = بلا فلتر
  });
});
