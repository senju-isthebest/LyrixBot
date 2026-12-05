const express = require('express');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { TIER } = require('../dashboard/services/rbac');

describe('إجراءات العضو تتطلب عضوية فعلية بالسيرفر النشط', () => {
  let db, tmpPath, server, base;
  beforeAll(async () => {
    ({ db, tmpPath } = freshTestDb());
    const app = express();
    app.use(express.urlencoded({ extended: true })); // كما بـ server.js (المحللات العامة)
    app.use((req, res, next) => {
      const who = req.headers['x-tier'];
      req.session = { user: { id: '444444444444444444', username: 't' }, csrfToken: 'tok',
        tierCache: { at: Date.now(), guildId: 'guildA', data: { tier: who, member: who === TIER.GUEST ? null : { roles: [] } } } };
      req.guildId = 'guildA';
      res.locals.t = k => k;
      res.render = v => res.send(`render:${v}`);
      next();
    });
    app.use(require('../dashboard/middleware/auth').attachTier); // كما بـ server.js: يقرأ tierCache من الجلسة
    app.use('/', require('../dashboard/routes/member'));
    await new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  });
  afterAll(async () => { await new Promise(r => server.close(r)); cleanupTestDb(tmpPath); });

  const post = (path, tier) => fetch(base + path, {
    method: 'POST', redirect: 'manual',
    headers: { 'x-tier': tier, 'Content-Type': 'application/x-www-form-urlencoded' }, body: '_csrf=tok',
  });
  const deletionRows = () => db.db.prepare('SELECT COUNT(*) c FROM data_deletion_requests').get().c;

  test('غير عضو (GUEST): طلب حذف البيانات = 403 ولا يُنشأ طلب', async () => {
    expect((await post('/profile/delete-my-data', TIER.GUEST)).status).toBe(403);
    expect(deletionRows()).toBe(0);
  });
  test('غير عضو (GUEST): التقديم = 403', async () => {
    expect((await post('/apply/staff', TIER.GUEST)).status).toBe(403);
  });
  test('عضو فعلي: طلب حذف البيانات يمرّ ويُنشأ الطلب', async () => {
    expect((await post('/profile/delete-my-data', TIER.MEMBER)).status).toBe(302);
    expect(deletionRows()).toBe(1);
  });
});

describe('attachTier يفشل بأمان', () => {
  test('استثناء بفحص الفئة → GUEST + next() (ما يعلّق ولا يخزّن كاش)', async () => {
    let attachTier;
    jest.isolateModules(() => {
      jest.doMock('../dashboard/services/rbac', () => ({
        TIER: { GUEST: 'guest', MEMBER: 'member', STAFF: 'staff', ADMIN: 'admin' },
        resolveUserTier: async () => { throw new Error('discord down'); },
      }));
      ({ attachTier } = require('../dashboard/middleware/auth'));
    });
    const req = { session: { user: { id: '1' } }, guildId: 'guildA' };
    const next = jest.fn();
    await attachTier(req, {}, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.userTier.tier).toBe('guest');
    expect(req.session.tierCache).toBeUndefined();
    jest.dontMock('../dashboard/services/rbac');
  });
});
