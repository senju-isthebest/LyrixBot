const fs = require('fs');
const path = require('path');
const { createFakeRouter, invoke } = require('./helpers/fakeRouter');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('routes/admin/shop — probot_enabled', () => {
  let db, tmpPath, router, flashes;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    router = createFakeRouter();
    flashes = [];
    require('../dashboard/routes/admin/shop')(router, { db, setFlash: (r, t, m) => flashes.push([t, m]) });
  });
  afterEach(() => cleanupTestDb(tmpPath));

  const form = (over = {}) => ({ name: 'VIP', price: '100', currency_label: 'ProBot Credits', enabled: 'on', ...over });

  test('create مع الـ checkbox → يُحفظ 1؛ بدونه → 0', async () => {
    await invoke(router, 'POST /admin/shop/create', { guildId: 'gA', body: form({ probot_enabled: 'on' }) });
    await invoke(router, 'POST /admin/shop/create', { guildId: 'gA', body: form({ name: 'Plain' }) });
    const [a, b] = db.getShopProducts('gA');
    expect(a.probot_enabled).toBe(1);
    expect(b.probot_enabled).toBe(0);
  });

  test('زر التفعيل/التعطيل السريع (يعيد إرسال الحقول المخفية) لا يفقد probot_enabled', async () => {
    await invoke(router, 'POST /admin/shop/create', { guildId: 'gA', body: form({ probot_enabled: 'on' }) });
    const p = db.getShopProducts('gA')[0];
    await invoke(router, 'POST /admin/shop/:id/update', { guildId: 'gA', params: { id: String(p.id) }, body: form({ enabled: '', probot_enabled: 'on' }) });
    const after = db.getShopProduct(p.id, 'gA');
    expect(after.enabled).toBe(0);
    expect(after.probot_enabled).toBe(1);
  });

  test('لا يمكن تعديل منتج سيرفر آخر (عزل)', async () => {
    await invoke(router, 'POST /admin/shop/create', { guildId: 'gA', body: form({ probot_enabled: 'on' }) });
    const p = db.getShopProducts('gA')[0];
    await invoke(router, 'POST /admin/shop/:id/update', { guildId: 'gB', params: { id: String(p.id) }, body: form({ probot_enabled: '' }) });
    expect(db.getShopProduct(p.id, 'gA').probot_enabled).toBe(1);
  });
});

describe('views/admin/shop.ejs — الفخ: نموذج الصف يجب أن يحمل probot_enabled', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'views', 'admin', 'shop.ejs'), 'utf8');
  test('نموذج /update يحوي hidden probot_enabled مرتبطاً بقيمة المنتج', () => {
    const start = src.indexOf('action="/admin/shop/<%= p.id %>/update"');
    const end = src.indexOf('</form>', start);
    expect(start).toBeGreaterThan(-1);
    const block = src.slice(start, end);
    expect(block).toMatch(/name="probot_enabled"[^>]*p\.probot_enabled \? 'on' : ''/);
  });
  test('نموذج الإنشاء يحوي checkbox باسم probot_enabled', () => {
    expect(src).toMatch(/type="checkbox" name="probot_enabled"/);
  });
});
