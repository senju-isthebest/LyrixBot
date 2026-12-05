const express = require('express');
const session = require('express-session');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('تسجيل الدخول عبر OAuth يولّد معرّف جلسة جديداً', () => {
  let db, tmpPath, server, base;

  beforeAll(async () => {
    ({ db, tmpPath } = freshTestDb());
    jest.resetModules();
    jest.doMock('../dashboard/services/discordApi', () => ({
      getAuthorizeUrl: (state) => `https://discord.test/authorize?state=${state}`,
      exchangeCodeForToken: async () => ({ access_token: 'tok-123' }),
      getMyUser: async () => ({ id: '555555555555555555', username: 'tester', global_name: 'T', avatar: null, discriminator: '0' }),
    }));
    const SqliteSessionStore = require('../dashboard/services/sqliteSessionStore');
    const app = express();
    app.use(session({
      name: 'lyrix.sid', store: new SqliteSessionStore({ ttlMs: 60000 }), secret: 'test-secret',
      resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: 'lax', secure: false },
    }));
    app.use((req, res, next) => { res.render = (view) => res.send(`render:${view}`); next(); }); // بلا محرك EJS بالاختبار
    app.get('/set-lang', (req, res) => { req.session.lang = 'ar'; res.send('ok'); });
    app.get('/whoami', (req, res) => res.json({ user: req.session.user?.id || null, lang: req.session.lang || null, active: req.session.activeGuildId || null }));
    app.use('/auth', require('../dashboard/routes/auth'));
    await new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  });
  afterAll(async () => { server.closeAllConnections?.(); await new Promise(r => server.close(r)); jest.dontMock('../dashboard/services/discordApi'); cleanupTestDb(tmpPath); });

  const sidFrom = (res) => (res.headers.getSetCookie().find(c => c.startsWith('lyrix.sid=')) || '').split(';')[0];
  const rowCount = (sidCookie) => {
    const raw = decodeURIComponent(sidCookie.split('=')[1]);           // s:<sid>.<sig>
    const sid = raw.slice(2, raw.lastIndexOf('.'));
    return db.db.prepare('SELECT COUNT(*) c FROM sessions WHERE sid = ?').get(sid).c;
  };

  test('المعرّف يتغير بعد الدخول، القديم يُحذف، الجديد مسجّل الدخول، واللغة محفوظة', async () => {
    const start = await fetch(`${base}/auth/discord`, { redirect: 'manual' });
    const before = sidFrom(start);
    expect(before).toMatch(/^lyrix\.sid=/);
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    await fetch(`${base}/set-lang`, { headers: { cookie: before } });
    expect(rowCount(before)).toBe(1);

    const cb = await fetch(`${base}/auth/discord/callback?code=abc&state=${state}`, { redirect: 'manual', headers: { cookie: before } });
    expect(cb.status).toBe(302);
    expect(cb.headers.get('location')).toBe('/servers');
    const after = sidFrom(cb);

    expect(after).toMatch(/^lyrix\.sid=/);
    expect(after).not.toBe(before);            // قبل الإصلاح: نفس المعرّف (لا Set-Cookie جديد)
    expect(rowCount(before)).toBe(0);          // الجلسة القديمة لم تعد صالحة
    expect(rowCount(after)).toBe(1);

    const me = await (await fetch(`${base}/whoami`, { headers: { cookie: after } })).json();
    expect(me).toEqual({ user: '555555555555555555', lang: 'ar', active: null });

    // المعرّف القديم (المزروع افتراضاً عند الضحية) لا يعطي أي هوية
    const old = await (await fetch(`${base}/whoami`, { headers: { cookie: before } })).json();
    expect(old.user).toBeNull();
  });

  test('حالة OAuth خاطئة: 400 ولا تسجيل دخول', async () => {
    const start = await fetch(`${base}/auth/discord`, { redirect: 'manual' });
    const ck = sidFrom(start);
    const cb = await fetch(`${base}/auth/discord/callback?code=abc&state=wrong`, { redirect: 'manual', headers: { cookie: ck } });
    expect(cb.status).toBe(400);
  });
});
