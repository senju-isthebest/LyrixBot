const express = require('express');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { TIER } = require('../dashboard/services/rbac');

function listen(app) {
  return new Promise(r => { const server = app.listen(0, () => r({ server, base: `http://127.0.0.1:${server.address().port}` })); });
}

describe('بوابات حسّاسة', () => {
  let db, tmpPath, servers = [];
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(async () => { await Promise.all(servers.map(s => new Promise(r => s.server.close(r)))); servers = []; cleanupTestDb(tmpPath); });

  async function adminApp(memberRoles) {
    const app = express();
    app.use((req, res, next) => {
      const data = { tier: TIER.ADMIN, member: { roles: memberRoles }, isAdmin: true, isStaff: true };
      req.session = { user: { id: 'u1', username: 'x' }, csrfToken: 't', tierCache: { at: Date.now(), guildId: 'guildA', data } };
      req.guildId = 'guildA';
      res.locals.t = k => k;
      res.render = view => res.send(`render:${view}`);
      next();
    });
    app.use('/', require('../dashboard/routes/admin'));
    const s = await listen(app); servers.push(s); return s.base;
  }

  test('payment-gateways: أدمن عادي ممنوع (403) لما يكون فيه مشرف أعلى معرّف', async () => {
    require('../utils/configResolver').setConfig('guildA', 'SUPER_ADMIN_ROLE_IDS', ['superRole']);
    const base = await adminApp(['someRole']);
    const res = await fetch(`${base}/admin/payment-gateways`);
    expect(res.status).toBe(403);
  });

  test('payment-gateways: صاحب رتبة المشرف الأعلى يدخل (مو 403)', async () => {
    require('../utils/configResolver').setConfig('guildA', 'SUPER_ADMIN_ROLE_IDS', ['superRole']);
    const base = await adminApp(['superRole']);
    const res = await fetch(`${base}/admin/payment-gateways`);
    expect(res.status).not.toBe(403);
  });

  test('payment-gateways: بدون SUPER_ADMIN_ROLE_IDS السلوك القديم محفوظ (أدمن مسموح)', async () => {
    const base = await adminApp([]);
    const res = await fetch(`${base}/admin/payment-gateways`);
    expect(res.status).not.toBe(403);
  });

  async function apiApp(session) {
    const app = express();
    app.use((req, res, next) => { req.session = session; req.guildId = 'guildA'; req.userTier = { tier: TIER.MEMBER }; next(); });
    app.use('/api', require('../dashboard/routes/api'));
    const s = await listen(app); servers.push(s); return s.base;
  }

  test('/api/activity: مجهول => 401 وما يتسرب شي', async () => {
    db.addActivityFeedEntry('guildA', 'سر داخلي', '✅');
    const base = await apiApp({});
    const res = await fetch(`${base}/api/activity`);
    expect(res.status).toBe(401);
    expect(await res.text()).not.toContain('سر داخلي');
  });

  test('/api/activity: مسجّل دخول يشوف سيرفره فقط', async () => {
    db.addActivityFeedEntry('guildA', 'حدث A', '✅');
    db.addActivityFeedEntry('guildB', 'حدث B', '✅');
    const base = await apiApp({ user: { id: 'u1' } });
    const body = await (await fetch(`${base}/api/activity`)).text();
    expect(body).toContain('حدث A');
    expect(body).not.toContain('حدث B');
  });
});
