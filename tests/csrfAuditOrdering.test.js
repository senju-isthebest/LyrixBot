const express = require('express');
const session = require('express-session');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { TIER } = require('../dashboard/services/rbac');
const { csrfTokenMiddleware } = require('../dashboard/middleware/csrf');

function listen(app) {
  return new Promise(r => { const s = app.listen(0, () => r({ server: s, base: `http://127.0.0.1:${s.address().port}` })); });
}

async function buildApp() {
  const app = express();
  app.use(session({ secret: 'x', resave: false, saveUninitialized: true }));
  app.use((req, res, next) => {
    req.session.user = { id: 'u1', username: 'tester' };
    req.session.tierCache = { at: Date.now(), guildId: 'guildA', data: { tier: TIER.ADMIN, isAdmin: true, isStaff: true } };
    req.guildId = 'guildA';
    res.locals.t = k => k;
    res.render = view => res.send(`render:${view}`);
    next();
  });
  app.use(csrfTokenMiddleware);
  app.get('/__csrf', (req, res) => res.json({ token: res.locals.csrfToken }));
  app.use('/', require('../dashboard/routes/admin'));
  const l = await listen(app);
  return l;
}

function cookieOf(res) {
  const c = res.headers.get('set-cookie');
  return c ? c.split(';')[0] : '';
}

describe('CSRF ثم التدقيق تحت /admin', () => {
  let db, tmpPath, s;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(async () => { if (s) await new Promise(r => s.server.close(r)); cleanupTestDb(tmpPath); });

  test('POST بلا توكن CSRF صحيح: يُرفض 403 ولا يُنتج سطر تدقيق', async () => {
    const id = db.createSuggestion('guildA', 'someone', 'اقتراح');
    s = await buildApp();
    const res = await fetch(`${s.base}/admin/suggestions/${id}/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: '_csrf=wrong-token',
    });
    expect(res.status).toBe(403);
    expect(db.getSuggestion(id, 'guildA')).toBeTruthy(); // ما انحذف
    expect(db.getServerAuditLog('guildA', { eventType: 'dashboard_action' })).toHaveLength(0);
  });

  test('POST بتوكن CSRF صحيح: ينجح، والتدقيق يُسجَّل سطر واحد بالضبط', async () => {
    const id = db.createSuggestion('guildA', 'someone', 'اقتراح');
    s = await buildApp();
    const t = await fetch(`${s.base}/__csrf`);
    const cookie = cookieOf(t);
    const { token } = await t.json();

    const res = await fetch(`${s.base}/admin/suggestions/${id}/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
      body: `_csrf=${token}`,
    });
    expect(res.status).not.toBe(403);
    expect(db.getSuggestion(id, 'guildA')).toBeFalsy(); // انحذف فعلاً
    expect(db.getServerAuditLog('guildA', { eventType: 'dashboard_action' })).toHaveLength(1);
  });
});

describe('crypto.timingSafeEqual لمقارنة توكن CSRF', () => {
  const { csrfProtection } = require('../dashboard/middleware/csrf');
  function run(provided, expected) {
    const req = { method: 'POST', session: { csrfToken: expected }, body: { _csrf: provided }, headers: {} };
    let status = null;
    const res = { locals: {}, status(c) { status = c; return this; }, render: () => {} };
    let called = false;
    csrfProtection(req, res, () => { called = true; });
    return { called, status };
  }
  test('توكن صحيح بنفس الطول: يمر', () => {
    expect(run('a'.repeat(48), 'a'.repeat(48)).called).toBe(true);
  });
  test('توكن خاطئ بنفس طول الصحيح: يُرفض 403 (ما يرمي خطأ)', () => {
    const r = run('b'.repeat(48), 'a'.repeat(48));
    expect(r.called).toBe(false);
    expect(r.status).toBe(403);
  });
  test('توكن بطول مختلف تماماً: يُرفض 403 ولا يرمي (timingSafeEqual كانت ترمي لو الطول مختلف)', () => {
    const r = run('short', 'a'.repeat(48));
    expect(r.called).toBe(false);
    expect(r.status).toBe(403);
  });
});
