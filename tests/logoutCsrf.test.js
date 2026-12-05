const express = require('express');
const session = require('express-session');
const fs = require('fs');
const path = require('path');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('logout CSRF', () => {
  let tmpPath, server, base, revoke;

  beforeAll(async () => {
    ({ tmpPath } = freshTestDb());
    jest.resetModules();
    revoke = jest.fn(async () => {});
    jest.doMock('../dashboard/services/discordApi', () => ({
      getAuthorizeUrl: () => 'https://x', exchangeCodeForToken: async () => ({}), getMyUser: async () => ({}),
      revokeToken: (...a) => revoke(...a),
    }));
    const Store = require('../dashboard/services/sqliteSessionStore');
    const { csrfTokenMiddleware } = require('../dashboard/middleware/csrf');
    const app = express();
    app.use(session({ name: 'lyrix.sid', store: new Store({ ttlMs: 60000, secret: 't' }), secret: 'ts', resave: false, saveUninitialized: false, cookie: { sameSite: 'lax' } }));
    app.use((req, res, next) => { res.render = (v) => res.status(res.statusCode).send(`render:${v}`); next(); });
    app.use(csrfTokenMiddleware);
    app.get('/login-as', (req, res) => { req.session.user = { id: '9', accessToken: 'tok-9' }; res.json({ csrf: req.session.csrfToken }); });
    app.get('/whoami', (req, res) => res.json({ user: req.session.user?.id || null }));
    app.use('/auth', require('../dashboard/routes/auth'));
    await new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  });
  afterAll(async () => { server.closeAllConnections?.(); await new Promise(r => server.close(r)); jest.dontMock('../dashboard/services/discordApi'); cleanupTestDb(tmpPath); });
  beforeEach(() => revoke.mockClear());

  async function login() {
    const r = await fetch(`${base}/login-as`);
    const cookie = r.headers.getSetCookie().find(c => c.startsWith('lyrix.sid=')).split(';')[0];
    return { cookie, csrf: (await r.json()).csrf };
  }
  const who = async (cookie) => (await (await fetch(`${base}/whoami`, { headers: { cookie } })).json()).user;
  const post = (cookie, body) => fetch(`${base}/auth/logout`, { method: 'POST', redirect: 'manual', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body });

  test('GET /auth/logout لا يُنهي الجلسة ولا يلغي التوكن', async () => {
    const { cookie } = await login();
    const r = await fetch(`${base}/auth/logout`, { headers: { cookie }, redirect: 'manual' });
    expect(r.status).toBe(302);
    expect(await who(cookie)).toBe('9');
    expect(revoke).not.toHaveBeenCalled();
  });

  test('POST بلا/بتوكن CSRF خاطئ → 403 والجلسة باقية', async () => {
    const { cookie } = await login();
    expect((await post(cookie, '')).status).toBe(403);
    expect((await post(cookie, '_csrf=wrong')).status).toBe(403);
    expect(await who(cookie)).toBe('9');
    expect(revoke).not.toHaveBeenCalled();
  });

  test('POST صحيح → الجلسة تُدمَّر + إلغاء التوكن + مسح الكوكي', async () => {
    const { cookie, csrf } = await login();
    const r = await post(cookie, `_csrf=${csrf}`);
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/');
    expect(r.headers.getSetCookie().join(';')).toMatch(/lyrix\.sid=;/);
    expect(await who(cookie)).toBeNull();
    await new Promise(r2 => setImmediate(r2));
    expect(revoke).toHaveBeenCalledWith('tok-9');
  });

  test('فشل إلغاء التوكن لا يمنع الخروج', async () => {
    revoke.mockRejectedValueOnce(new Error('discord down'));
    const { cookie, csrf } = await login();
    expect((await post(cookie, `_csrf=${csrf}`)).status).toBe(302);
    expect(await who(cookie)).toBeNull();
  });

  test('القوالب تستخدم نموذج POST مع _csrf ولا رابط GET للخروج', () => {
    for (const f of ['views/partials/sidebar.ejs', 'views/member/servers.ejs']) {
      const src = fs.readFileSync(path.join(__dirname, '../dashboard', f), 'utf8');
      expect(src).not.toMatch(/href="\/auth\/logout"/);
      expect(src).toMatch(/<form method="POST" action="\/auth\/logout"[^>]*><input type="hidden" name="_csrf"/);
    }
  });
});
