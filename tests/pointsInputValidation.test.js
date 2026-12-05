const express = require('express');
const crypto = require('crypto');
const { parsePointsAmount, isValidUserId, MAX_ADJUSTMENT } = require('../utils/pointsInput');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('parsePointsAmount / isValidUserId (وحدة)', () => {
  test.each([[5, 5], ['-7', -7], [' +12 ', 12], [MAX_ADJUSTMENT, MAX_ADJUSTMENT], [-MAX_ADJUSTMENT, -MAX_ADJUSTMENT]])('يقبل %p', (raw, exp) => {
    expect(parsePointsAmount(raw)).toBe(exp);
  });
  test.each([[0], ['0'], [1.5], ['1.5'], ['1e3'], ['99999999999999999999'], [MAX_ADJUSTMENT + 1], [NaN], [Infinity], [null], [undefined], [{}], [[5]], [''], ['abc']])('يرفض %p', raw => {
    expect(parsePointsAmount(raw)).toBeNull();
  });
  test('userId', () => {
    expect(isValidUserId('123456789012345678')).toBe(true);
    for (const bad of ['u1', '', '12345', "1' OR 1=1", null, 123456789012345678]) expect(isValidUserId(bad)).toBe(false);
  });
});

describe('POST /api/v1/points/:userId/add يطبّق التحقق (HTTP حقيقي)', () => {
  let db, tmpPath, server, base, key;
  const UID = '333333333333333333';
  beforeAll(async () => {
    process.env.GUILD_ID = 'guildA';
    ({ db, tmpPath } = freshTestDb());
    const raw = 'lyrix_' + crypto.randomBytes(8).toString('hex');
    db.addApiKey('guildA', crypto.createHash('sha256').update(raw).digest('hex'), 't', ['read', 'write'], 'a');
    key = raw;
    const app = express();
    app.use((req, res, next) => { req.session = {}; next(); });
    app.use(require('../dashboard/middleware/guildContext').resolveGuildContext);
    app.use('/api/v1', require('../dashboard/routes/public-api'));
    await new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}/api/v1`; r(); }); });
  });
  afterAll(async () => { await new Promise(r => server.close(r)); cleanupTestDb(tmpPath); delete process.env.GUILD_ID; });

  const add = (uid, amount) => fetch(`${base}/points/${uid}/add`, {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount }),
  });

  test('مبلغ ضخم/كسري/نصي/صفري = 400 والنقاط ما تتغير', async () => {
    for (const bad of [1e20, 1.5, '1e3', 0, MAX_ADJUSTMENT + 1, null, 'abc']) expect((await add(UID, bad)).status).toBe(400);
    expect(db.getUser(UID, 'guildA').points).toBe(0);
  });
  test('userId غير snowflake = 400 ولا يُنشأ صف', async () => {
    expect((await add('not-a-user', 5)).status).toBe(400);
    expect(db.db.prepare("SELECT 1 FROM users WHERE user_id = 'not-a-user'").get()).toBeUndefined();
  });
  test('مدخل صالح يشتغل، سالب يخصم', async () => {
    expect((await add(UID, 40)).status).toBe(200);
    expect((await add(UID, -15)).status).toBe(200);
    expect(db.getUser(UID, 'guildA').points).toBe(25);
  });
});
