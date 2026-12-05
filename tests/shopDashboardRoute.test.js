const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('لوحة التحكم /admin/shop — مسارات حقيقية', () => {
  let db, tmpPath, app, setFlash;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    setFlash = jest.fn();
    const route = require('../dashboard/routes/admin/shop');
    app = await startTestApp(route, { db, setFlash }, { guildId: 'guildA' });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('POST /admin/shop/create يضيف منتجاً فعلياً بالسيرفر الحالي', async () => {
    const res = await fetch(`${app.baseUrl}/admin/shop/create`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ name: 'رتبة VIP', price: '5', currency_label: 'USD', reward_type: 'manual', enabled: 'on' }),
    });
    expect(res.status).toBe(302);
    const products = db.getShopProducts('guildA');
    expect(products).toHaveLength(1);
    expect(products[0].name).toBe('رتبة VIP');
  });

  test('POST /admin/shop/create برابط سعر غير صالح (نص بدل رقم) يُرفض بدون إضافة أي شيء', async () => {
    const res = await fetch(`${app.baseUrl}/admin/shop/create`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ name: 'منتج', price: 'ليس رقماً', currency_label: 'USD' }),
    });
    expect(res.status).toBe(302);
    expect(db.getShopProducts('guildA')).toHaveLength(0);
    expect(setFlash).toHaveBeenCalledWith(expect.anything(), 'error', expect.any(String));
  });

  test('POST /admin/shop/:id/update لا يقدر يعدّل منتج سيرفر ثاني', async () => {
    const otherGuildProductId = db.createShopProduct('guildOther', { name: 'منتج سيرفر ثاني', price: 10 });

    const res = await fetch(`${app.baseUrl}/admin/shop/${otherGuildProductId}/update`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ name: 'تم الاختراق', price: '999' }),
    });
    expect(res.status).toBe(302);
    expect(setFlash).toHaveBeenCalledWith(expect.anything(), 'error', expect.any(String));

    const stillOriginal = db.getShopProduct(otherGuildProductId, 'guildOther');
    expect(stillOriginal.name).toBe('منتج سيرفر ثاني'); // ما تغيّر
  });

  test('POST /admin/shop/:id/delete لا يقدر يحذف منتج سيرفر ثاني', async () => {
    const otherGuildProductId = db.createShopProduct('guildOther', { name: 'منتج سيرفر ثاني', price: 10 });

    await fetch(`${app.baseUrl}/admin/shop/${otherGuildProductId}/delete`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({}),
    });

    expect(db.getShopProduct(otherGuildProductId, 'guildOther')).toBeTruthy(); // لسا موجود
  });

  test('تعديل شرعي بنفس السيرفر ينجح فعلياً', async () => {
    const id = db.createShopProduct('guildA', { name: 'اسم قديم', price: 1 });

    const res = await fetch(`${app.baseUrl}/admin/shop/${id}/update`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ name: 'اسم جديد', price: '15', currency_label: 'EUR', reward_type: 'manual', enabled: 'on' }),
    });
    expect(res.status).toBe(302);
    const updated = db.getShopProduct(id, 'guildA');
    expect(updated.name).toBe('اسم جديد');
    expect(updated.price).toBe(15);
  });
});
