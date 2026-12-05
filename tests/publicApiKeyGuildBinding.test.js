const express = require('express');
const crypto = require('crypto');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const SHARED = '111111111111111111';
const U1 = '222222222222222222';
const sha = k => crypto.createHash('sha256').update(k).digest('hex');

describe('Public API — ربط المفتاح بالسيرفر الذي أصدره', () => {
  let db, tmpPath, servers = [];

  beforeEach(() => {
    process.env.GUILD_ID = 'guildA'; // السيرفر الافتراضي من .env (سلوك التنصيب الأحادي القديم)
    ({ db, tmpPath } = freshTestDb());
  });
  afterEach(async () => {
    await Promise.all(servers.map(s => new Promise(r => s.close(r))));
    servers = [];
    cleanupTestDb(tmpPath);
    delete process.env.GUILD_ID;
  });

  async function start(session) {
    const app = express();
    app.use((req, res, next) => { req.session = session; next(); });
    app.use(require('../dashboard/middleware/guildContext').resolveGuildContext);
    app.use('/api/v1', require('../dashboard/routes/public-api'));
    return new Promise(resolve => {
      const server = app.listen(0, () => {
        servers.push(server);
        resolve(`http://127.0.0.1:${server.address().port}/api/v1`);
      });
    });
  }

  function makeKey(guildId, scopes) {
    const raw = `lyrix_${crypto.randomBytes(12).toString('hex')}`;
    db.addApiKey(guildId, sha(raw), 'test', scopes, 'admin1');
    return raw;
  }
  const auth = k => ({ headers: { Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' } });

  test('مفتاح سيرفر B لا يقرأ متصدرين سيرفر A (الافتراضي من .env)', async () => {
    db.addPoints('userA', 'guildA', 500, 't');
    db.addPoints('userB', 'guildB', 300, 't');
    const base = await start({});
    const res = await fetch(`${base}/leaderboard`, auth(makeKey('guildB', ['read'])));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.guildId).toBe('guildB');
    expect(body.entries.map(e => e.user_id)).toEqual(['userB']);
  });

  test('مفتاح سيرفر B بصلاحية write يعدّل نقاط B فقط ولا يلمس نقاط A', async () => {
    db.addPoints(SHARED, 'guildA', 100, 't');
    const base = await start({});
    const res = await fetch(`${base}/points/${SHARED}/add`, {
      method: 'POST', ...auth(makeKey('guildB', ['read', 'write'])), body: JSON.stringify({ amount: 50 }),
    });
    expect(res.status).toBe(200);
    expect(db.getUser(SHARED, 'guildB').points).toBe(50);
    expect(db.getUser(SHARED, 'guildA').points).toBe(100); // قبل الإصلاح: 150
  });

  test('مفتاح سيرفر B يرى إحصاءات تذاكر/اقتراحات B فقط', async () => {
    db.db.prepare("INSERT INTO suggestions (guild_id, user_id, content) VALUES ('guildA','u1','اقتراح سري من A')").run();
    db.db.prepare("INSERT INTO suggestions (guild_id, user_id, content) VALUES ('guildB','u2','اقتراح B')").run();
    const base = await start({});
    const key = makeKey('guildB', ['read']);
    const text = await (await fetch(`${base}/suggestions`, auth(key))).text();
    expect(text).toContain('اقتراح B');
    expect(text).not.toContain('اقتراح سري من A');
  });

  test('مفتاح السيرفر الافتراضي يبقى يشتغل على سيرفره (السلوك القديم محفوظ)', async () => {
    db.addPoints('userA', 'guildA', 500, 't');
    const base = await start({});
    const body = await (await fetch(`${base}/leaderboard`, auth(makeKey('guildA', ['read'])))).json();
    expect(body.guildId).toBe('guildA');
    expect(body.entries.map(e => e.user_id)).toEqual(['userA']);
  });

  test('جلسة متصفح بسيرفر نشط مختلف لا تغلب سيرفر المفتاح', async () => {
    db.addPoints('userB', 'guildB', 300, 't');
    db.addPoints('userC', 'guildC', 900, 't');
    const base = await start({ user: { id: 'x' }, activeGuildId: 'guildC' });
    const body = await (await fetch(`${base}/leaderboard`, auth(makeKey('guildB', ['read'])))).json();
    expect(body.guildId).toBe('guildB');
    expect(body.entries.map(e => e.user_id)).toEqual(['userB']);
  });

  test('مفتاح بدون guild_id (صف تالف) يفشل بأمان: 403 وما يعدّل شيء', async () => {
    const raw = 'lyrix_orphan_key';
    db.db.prepare("INSERT INTO api_keys (guild_id, key_hash, scopes) VALUES ('', ?, '[\"read\",\"write\"]')").run(sha(raw));
    const base = await start({});
    const get = await fetch(`${base}/leaderboard`, auth(raw));
    const post = await fetch(`${base}/points/${U1}/add`, { method: 'POST', ...auth(raw), body: JSON.stringify({ amount: 10 }) });
    expect(get.status).toBe(403);
    expect(post.status).toBe(403);
    expect(db.getUser(U1, 'guildA').points).toBe(0);
    expect(db.getUser(U1, '').points).toBe(0);
  });

  test('أساسيات المصادقة: بلا مفتاح/مفتاح ملغى = 401، مفتاح read لا يكتب = 403', async () => {
    const base = await start({});
    expect((await fetch(`${base}/leaderboard`)).status).toBe(401);
    const revoked = makeKey('guildA', ['read']);
    db.db.prepare('UPDATE api_keys SET revoked = 1 WHERE key_hash = ?').run(sha(revoked));
    expect((await fetch(`${base}/leaderboard`, auth(revoked))).status).toBe(401);
    const readOnly = makeKey('guildA', ['read']);
    const res = await fetch(`${base}/points/${U1}/add`, { method: 'POST', ...auth(readOnly), body: JSON.stringify({ amount: 5 }) });
    expect(res.status).toBe(403);
    expect(db.getUser(U1, 'guildA').points).toBe(0);
  });
});
