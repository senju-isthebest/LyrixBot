const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');
const { refundOrderViaRest } = require('../dashboard/services/shopRefund');

const ROLE = '10000000000000001';
const mkProduct = (db, g, o = {}) => db.createShopProduct(g, { name: 'p', price: 10, currency_label: 'USD', reward_type: 'manual', enabled: true, stock: null, ...o });
const mkOrder = (db, g, pid, buyer = 'u1', extra = {}) => db.createShopOrderIfAvailable(g, { product: db.getShopProduct(pid, g), buyerUserId: buyer, ticketId: null, channelId: null, ...extra });

describe('كوبونات (قاعدة بيانات)', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('خصم صحيح: السعر والـ snapshot، واستخدام الكوبون يزيد ذرّياً', () => {
    const p = mkProduct(db, 'gA', { price: 19.99 });
    db.createShopCoupon('gA', { code: 'save25', percentOff: 25 });
    const id = mkOrder(db, 'gA', p, 'u1', { couponCode: 'SAVE25' });
    const o = db.getShopOrder(id, 'gA');
    expect(o.price_snapshot).toBe(14.99);
    expect(o).toMatchObject({ coupon_code_snapshot: 'SAVE25', discount_percent_snapshot: 25 });
    expect(db.getShopCoupons('gA')[0].uses).toBe(1);
  });
  test('آخر استخدام: الأول ينجح والثاني { error: exhausted } بلا طلب ولا استهلاك', () => {
    const p = mkProduct(db, 'gA');
    db.createShopCoupon('gA', { code: 'ONCE', percentOff: 10, maxUses: 1 });
    expect(typeof mkOrder(db, 'gA', p, 'u1', { couponCode: 'ONCE' })).toBe('number');
    expect(mkOrder(db, 'gA', p, 'u2', { couponCode: 'ONCE' })).toEqual({ error: 'exhausted' });
    expect(db.getShopOrders('gA')).toHaveLength(1);
    expect(db.getShopCoupons('gA')[0].uses).toBe(1);
  });
  test('نفس العضو لا يكرر الكوبون؛ الإلغاء يحرر الاستخدام فيصح مجدداً', () => {
    const p = mkProduct(db, 'gA');
    db.createShopCoupon('gA', { code: 'ONE', percentOff: 10 });
    const id = mkOrder(db, 'gA', p, 'u1', { couponCode: 'ONE' });
    expect(mkOrder(db, 'gA', p, 'u1', { couponCode: 'ONE' })).toEqual({ error: 'already_used' });
    expect(db.cancelShopOrder(id, 'gA')).toBe(true);
    expect(db.getShopCoupons('gA')[0].uses).toBe(0);
    expect(db.cancelShopOrder(id, 'gA')).toBe(false);        // تكرار الإلغاء لا يحرر مرتين
    expect(db.getShopCoupons('gA')[0].uses).toBe(0);
    expect(typeof mkOrder(db, 'gA', p, 'u1', { couponCode: 'ONE' })).toBe('number');
  });
  test.each([
    ['كود غير موجود', 'NOPE', {}], ['كود بصيغة خاطئة', "a'b", {}],
  ])('رفض: %s', (_n, code) => {
    const p = mkProduct(db, 'gA');
    expect(mkOrder(db, 'gA', p, 'u1', { couponCode: code })).toEqual({ error: 'invalid' });
  });
  test('منتهي، معطّل، منتج مختلف', () => {
    const p = mkProduct(db, 'gA'); const q = mkProduct(db, 'gA', { name: 'q' });
    db.createShopCoupon('gA', { code: 'OLD', percentOff: 10, expiresAt: new Date(Date.now() - 1000).toISOString() });
    db.createShopCoupon('gA', { code: 'OFF', percentOff: 10 });
    db.setShopCouponActive(db.getShopCoupons('gA').find(c => c.code === 'OFF').id, 'gA', false);
    db.createShopCoupon('gA', { code: 'ONLYQ', percentOff: 10, productId: q });
    expect(mkOrder(db, 'gA', p, 'u1', { couponCode: 'OLD' })).toEqual({ error: 'expired' });
    expect(mkOrder(db, 'gA', p, 'u1', { couponCode: 'OFF' })).toEqual({ error: 'invalid' });
    expect(mkOrder(db, 'gA', p, 'u1', { couponCode: 'ONLYQ' })).toEqual({ error: 'wrong_product' });
    expect(typeof mkOrder(db, 'gA', q, 'u1', { couponCode: 'ONLYQ' })).toBe('number');
  });
  test('كوبون سيرفر آخر لا يعمل، ونفس الكود مسموح بسيرفرين، وتكرار الكود بنفس السيرفر مرفوض', () => {
    const pa = mkProduct(db, 'gA');
    db.createShopCoupon('gB', { code: 'SHARED', percentOff: 50 });
    expect(mkOrder(db, 'gA', pa, 'u1', { couponCode: 'SHARED' })).toEqual({ error: 'invalid' });
    expect(db.createShopCoupon('gA', { code: 'SHARED', percentOff: 10 })).toEqual(expect.any(Number));
    expect(db.createShopCoupon('gA', { code: 'shared', percentOff: 10 })).toBe(false);
  });
  test('مع كوبون ومخزون: يحجز الاثنين ولا يستهلك الكوبون لو نفد المخزون', () => {
    const p = mkProduct(db, 'gA', { stock: 1 });
    db.createShopCoupon('gA', { code: 'C1', percentOff: 10 });
    expect(typeof mkOrder(db, 'gA', p, 'u1')).toBe('number');
    expect(mkOrder(db, 'gA', p, 'u2', { couponCode: 'C1' })).toBeNull();
    expect(db.getShopCoupons('gA')[0].uses).toBe(0);
  });
});

describe('استرداد (قاعدة بيانات + خدمة)', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));
  const api = () => ({ removeGuildMemberRole: jest.fn(async () => {}) });

  test('مؤكَّد فقط؛ ذرّي (الثاني false)؛ يستبعد من الإيراد ويعيد المخزون ويسحب الرتبة', async () => {
    const p = mkProduct(db, 'gA', { stock: 2, reward_type: 'add_role', reward_role_id: ROLE });
    const o = mkOrder(db, 'gA', p, 'buyer1');
    expect((await refundOrderViaRest(db, api(), 'gA', o, 'x', 'r')).reason).toBe('not_confirmed'); // معلّق
    db.confirmShopOrder(o, 'gA', 'staff'); db.decrementShopProductStock(p, 'gA');
    const d = api();
    const [a, b] = await Promise.all([refundOrderViaRest(db, d, 'gA', o, 'u', 'مبرر'), refundOrderViaRest(db, d, 'gA', o, 'u', 'مبرر')]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(d.removeGuildMemberRole).toHaveBeenCalledTimes(1);
    expect(d.removeGuildMemberRole).toHaveBeenCalledWith('gA', 'buyer1', ROLE);
    expect(db.getShopProduct(p, 'gA').stock).toBe(2);
    expect(db.getShopOrder(o, 'gA')).toMatchObject({ status: 'refunded', refund_reason: 'مبرر' });
    expect(db.getShopStats('gA')).toMatchObject({ confirmedCount: 0, refundedCount: 1, revenueByCurrency: [] });
    expect(db.db.prepare("SELECT event_type FROM notification_queue WHERE guild_id='gA'").all().map(e => e.event_type)).toContain('shop_refund');
  });
  test('فشل سحب الرتبة لا يلغي الاسترداد ويُبلَّغ به', async () => {
    const p = mkProduct(db, 'gA', { reward_type: 'add_role', reward_role_id: ROLE });
    const o = mkOrder(db, 'gA', p); db.confirmShopOrder(o, 'gA', 's');
    const r = await refundOrderViaRest(db, { removeGuildMemberRole: jest.fn(async () => { throw new Error('403'); }) }, 'gA', o, 'u', 'r');
    expect(r).toMatchObject({ ok: true, roleRemoved: false });
    expect(db.getShopOrder(o, 'gA').status).toBe('refunded');
  });
  test('طلب سيرفر آخر: لا يُسترد ولا تُسحب رتبة', async () => {
    const p = mkProduct(db, 'gB', { reward_type: 'add_role', reward_role_id: ROLE });
    const o = mkOrder(db, 'gB', p); db.confirmShopOrder(o, 'gB', 's');
    const d = api();
    expect((await refundOrderViaRest(db, d, 'gA', o, 'u', 'r')).reason).toBe('order_not_found');
    expect(db.getShopOrder(o, 'gB').status).toBe('confirmed');
    expect(d.removeGuildMemberRole).not.toHaveBeenCalled();
  });
  test('استرداد طلب بكوبون يحرر استخدام الكوبون مرة واحدة', async () => {
    const p = mkProduct(db, 'gA');
    db.createShopCoupon('gA', { code: 'REF', percentOff: 10, maxUses: 1 });
    const o = mkOrder(db, 'gA', p, 'u1', { couponCode: 'REF' }); db.confirmShopOrder(o, 'gA', 's');
    await refundOrderViaRest(db, api(), 'gA', o, 'u', 'r');
    expect(db.getShopCoupons('gA')[0].uses).toBe(0);
  });
});

describe('/admin/shop: كوبونات واسترداد (HTTP)', () => {
  let db, tmpPath, app, setFlash, discordApi;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    setFlash = jest.fn();
    discordApi = { getGuildRoles: jest.fn(async () => [{ id: ROLE }]), removeGuildMemberRole: jest.fn(async () => {}) };
    app = await startTestApp(require('../dashboard/routes/admin/shop'), { db, setFlash, discordApi }, { guildId: 'guildA' });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });
  const post = (p, body) => fetch(app.baseUrl + p, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const future = () => new Date(Date.now() + 86400000).toISOString().slice(0, 16);

  test('إنشاء كوبون صالح؛ ثم تكرار الكود مرفوض', async () => {
    await post('/admin/shop/coupons/create', { code: 'welcome10', percent_off: '10', max_uses: '5', expires_at: future() });
    const [c] = db.getShopCoupons('guildA');
    expect(c).toMatchObject({ code: 'WELCOME10', percent_off: 10, max_uses: 5 });
    await post('/admin/shop/coupons/create', { code: 'WELCOME10', percent_off: '20' });
    expect(db.getShopCoupons('guildA')).toHaveLength(1);
  });
  test.each([
    ['كود قصير', { code: 'ab', percent_off: '10' }], ['رموز', { code: 'a-b-c', percent_off: '10' }],
    ['نسبة 0', { code: 'ABC', percent_off: '0' }], ['نسبة 100', { code: 'ABC', percent_off: '100' }], ['نسبة عشرية', { code: 'ABC', percent_off: '10.5' }],
    ['استخدامات 0', { code: 'ABC', percent_off: '10', max_uses: '0' }], ['انتهاء بالماضي', { code: 'ABC', percent_off: '10', expires_at: '2020-01-01T00:00' }],
    ['انتهاء غير صالح', { code: 'ABC', percent_off: '10', expires_at: 'zzz' }],
  ])('رفض: %s', async (_n, body) => {
    await post('/admin/shop/coupons/create', body);
    expect(db.getShopCoupons('guildA')).toHaveLength(0);
  });
  test('ربط الكوبون بمنتج سيرفر آخر مرفوض، وتبديل كوبون سيرفر آخر لا يؤثر', async () => {
    const other = mkProduct(db, 'guildB');
    await post('/admin/shop/coupons/create', { code: 'ABC', percent_off: '10', product_id: String(other) });
    expect(db.getShopCoupons('guildA')).toHaveLength(0);
    db.createShopCoupon('guildB', { code: 'BBB', percentOff: 10 });
    const bid = db.getShopCoupons('guildB')[0].id;
    await post(`/admin/shop/coupons/${bid}/toggle`, {});
    expect(db.getShopCoupons('guildB')[0].active).toBe(1);
  });
  test('استرداد عبر الراوت: يتطلب سبباً، ولطلب هذا السيرفر فقط', async () => {
    const p = mkProduct(db, 'guildA', { reward_type: 'add_role', reward_role_id: ROLE });
    const o = mkOrder(db, 'guildA', p, 'b1'); db.confirmShopOrder(o, 'guildA', 's');
    await post(`/admin/shop/orders/${o}/refund`, { reason: '' });
    expect(db.getShopOrder(o, 'guildA').status).toBe('confirmed');
    await post(`/admin/shop/orders/${o}/refund`, { reason: 'x'.repeat(201) });
    expect(db.getShopOrder(o, 'guildA').status).toBe('confirmed');
    await post(`/admin/shop/orders/${o}/refund`, { reason: 'duplicate payment' });
    expect(db.getShopOrder(o, 'guildA')).toMatchObject({ status: 'refunded', refund_reason: 'duplicate payment' });
    expect(discordApi.removeGuildMemberRole).toHaveBeenCalledTimes(1);
    const pb = mkProduct(db, 'guildB'); const ob = mkOrder(db, 'guildB', pb); db.confirmShopOrder(ob, 'guildB', 's');
    await post(`/admin/shop/orders/${ob}/refund`, { reason: 'attack' });
    expect(db.getShopOrder(ob, 'guildB').status).toBe('confirmed');
  });
  test('الصفحة والـ CSV يعرضان refunded والفلتر يقبله', async () => {
    const p = mkProduct(db, 'guildA'); const o = mkOrder(db, 'guildA', p); db.confirmShopOrder(o, 'guildA', 's'); db.refundShopOrder(o, 'guildA', 'u', 'r');
    const csv = await (await fetch(app.baseUrl + '/admin/shop/orders.csv?status=refunded')).text();
    expect(csv.trim().split('\n')).toHaveLength(2);
  });
});
