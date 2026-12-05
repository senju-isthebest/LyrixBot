const express = require('express');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('/api/appearance', () => {
  let db, tmpPath, server, base, session;
  const CSRF = 'tok-123';
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    jest.resetModules();
    const router = require('../dashboard/routes/appearance');
    const app = express();
    session = { user: { id: 'u1' }, csrfToken: CSRF };
    app.use((req, res, next) => { req.session = session.user === undefined ? {} : session; next(); });
    app.use('/api', router);
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}/api/appearance`;
  });
  afterEach(async () => { await new Promise((r) => server.close(r)); cleanupTestDb(tmpPath); });

  const put = (body, headers = {}) => fetch(base, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': CSRF, ...headers }, body: JSON.stringify(body) });
  const now = () => Date.now();

  test('بلا جلسة → 401 للقراءة والكتابة والحذف', async () => {
    session = { }; // لا user
    expect((await fetch(base)).status).toBe(401);
    expect((await put({ prefs: {}, theme: 'light', updatedAt: now() })).status).toBe(401);
    expect((await fetch(base, { method: 'DELETE', headers: { 'X-CSRF-Token': CSRF } })).status).toBe(401);
  });

  test('CSRF مطلوب للكتابة والحذف', async () => {
    const bad = await fetch(base, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefs: {}, theme: 'light', updatedAt: now() }) });
    expect(bad.status).toBe(403);
    expect((await put({ prefs: {}, theme: 'light', updatedAt: now() }, { 'X-CSRF-Token': 'wrong' })).status).toBe(403);
    expect((await fetch(base, { method: 'DELETE' })).status).toBe(403);
    expect(db.getUserAppearance('u1')).toBeNull();
  });

  test('الكتابة تمر عبر sanitize: قيم خبيثة تُحيَّد، الموسيقى المخصصة لا تُزامَن', async () => {
    const r = await put({ prefs: { font: 'x}body{display:none', bg: '<img>', fontScale: 999, emojiSet: 'native', music: { on: true, mood: 'custom', volume: 5 }, evil: 'y', __proto__: { polluted: 1 } }, theme: 'ocean', updatedAt: now() });
    expect(r.status).toBe(200);
    const got = await (await fetch(base)).json();
    expect(got.theme).toBe('ocean');
    expect(got.prefs).toMatchObject({ font: 'system', bg: 'classic', fontScale: 100, emojiSet: 'native', music: { on: true, mood: 'calm', volume: 5 } });
    expect(got.prefs.evil).toBeUndefined();
    expect({}.polluted).toBeUndefined();
  });

  test('ثيم غير معروف أو طابع وقت غير منطقي → 400 ولا يُخزَّن شيء', async () => {
    expect((await put({ prefs: {}, theme: 'hacker', updatedAt: now() })).status).toBe(400);
    expect((await put({ prefs: {}, theme: 'light', updatedAt: 'abc' })).status).toBe(400);
    expect((await put({ prefs: {}, theme: 'light', updatedAt: now() + 3600 * 1000 })).status).toBe(400);
    expect((await put([1, 2])).status).toBe(400);
    expect(db.getUserAppearance('u1')).toBeNull();
  });

  test('حد الحجم 4KB', async () => {
    const r = await put({ prefs: { junk: 'a'.repeat(6000) }, theme: 'light', updatedAt: now() });
    expect([400, 413]).toContain(r.status);
    expect(db.getUserAppearance('u1')).toBeNull();
  });

  test('الأحدث يفوز: نسخة أقدم لا تكتب فوق أحدث', async () => {
    const t = now() - 1000;
    await put({ prefs: { bg: 'stars' }, theme: 'light', updatedAt: t });
    const older = await (await put({ prefs: { bg: 'waves' }, theme: 'void', updatedAt: t - 500 })).json();
    expect(older.written).toBe(false);
    expect((await (await fetch(base)).json())).toMatchObject({ theme: 'light', prefs: { bg: 'stars' } });
    const newer = await (await put({ prefs: { bg: 'waves' }, theme: 'void', updatedAt: t + 500 })).json();
    expect(newer.written).toBe(true);
    expect((await (await fetch(base)).json())).toMatchObject({ theme: 'void', prefs: { bg: 'waves' } });
  });

  test('عزل المستخدمين: كل حساب يرى/يحذف نسخته فقط', async () => {
    await put({ prefs: { bg: 'stars' }, theme: 'light', updatedAt: now() });
    session = { user: { id: 'u2' }, csrfToken: CSRF };
    expect((await (await fetch(base)).json()).prefs).toBeNull();
    await fetch(base, { method: 'DELETE', headers: { 'X-CSRF-Token': CSRF } });
    expect(db.getUserAppearance('u1')).not.toBeNull();
    session = { user: { id: 'u1' }, csrfToken: CSRF };
    await fetch(base, { method: 'DELETE', headers: { 'X-CSRF-Token': CSRF } });
    expect(db.getUserAppearance('u1')).toBeNull();
  });

  test('الهجرة آمنة للتكرار والجدول بلا ربط بسيرفر', () => {
    const cols = db.db.prepare('PRAGMA table_info(user_appearance)').all().map((c) => c.name);
    expect(cols).toEqual(['user_id', 'prefs', 'theme', 'updated_at']);
    expect(() => db.db.exec('CREATE TABLE IF NOT EXISTS user_appearance (user_id TEXT PRIMARY KEY, prefs TEXT NOT NULL, theme TEXT NOT NULL DEFAULT \'system\', updated_at INTEGER NOT NULL)')).not.toThrow();
  });
});
