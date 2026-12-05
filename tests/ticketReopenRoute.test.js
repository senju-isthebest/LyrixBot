const express = require('express');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { TIER } = require('../dashboard/services/rbac');

describe('POST /admin/tickets/:id/reopen', () => {
  let db, tmpPath, server, base, cfg;
  const sessions = new Map();
  beforeAll(async () => {
    ({ db, tmpPath } = freshTestDb());
    cfg = require('../utils/configResolver');
    const app = express();
    app.use((req, res, next) => {
      if (!sessions.has('s')) sessions.set('s', {});
      const s = sessions.get('s');
      Object.assign(s, { user: { id: '900000000000000001', username: 'dash' }, csrfToken: 'tok', tierCache: { at: Date.now(), guildId: 'guildA', data: { tier: TIER.ADMIN, member: { roles: [] }, isAdmin: true, isStaff: true } } });
      req.session = s; req.guildId = 'guildA';
      res.locals.t = k => k;
      res.render = (view) => res.json({ view });
      next();
    });
    app.use('/', require('../dashboard/routes/admin'));
    await new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  });
  afterAll(async () => { server.closeAllConnections?.(); await new Promise(r => server.close(r)); cleanupTestDb(tmpPath); });
  beforeEach(() => { db.db.prepare('DELETE FROM tickets').run(); db.db.prepare('DELETE FROM ticket_action_requests').run(); sessions.clear(); cfg.setConfig('guildA', 'TICKET_REOPEN_DAYS', 7); });

  const add = (o = {}) => Number(db.db.prepare('INSERT INTO tickets (guild_id, channel_id, user_id, status) VALUES (?, ?, ?, ?)').run(o.guild || 'guildA', `c${Math.random()}`, 'u1', o.status || 'closed').lastInsertRowid);
  const post = (id, csrf = true) => fetch(`${base}/admin/tickets/${id}/reopen`, {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(csrf ? { _csrf: 'tok' } : {}).toString(),
  });
  const flash = () => sessions.get('s')?.flash;
  const rows = () => db.db.prepare('SELECT * FROM ticket_action_requests').all();

  test('تذكرة مغلقة: يسجّل طلباً pending باسم المنفّذ ولا ينفّذ شيئاً', async () => {
    const id = add();
    const r = await post(id);
    expect(r.status).toBe(302);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ guild_id: 'guildA', actor_id: '900000000000000001', ticket_id: id, action: 'reopen', status: 'pending' });
    expect(db.getTicketById(id).status).toBe('closed');
    expect(flash().type).toBe('success');
  });

  test('تذكرة سيرفر آخر: "غير موجودة" بلا طلب', async () => {
    const id = add({ guild: 'guildB' });
    await post(id);
    expect(rows()).toHaveLength(0);
    expect(flash().type).toBe('error');
  });

  test('تذكرة غير مغلقة / ميزة معطّلة / غير موجودة: لا طلب', async () => {
    await post(add({ status: 'open' }));
    cfg.setConfig('guildA', 'TICKET_REOPEN_DAYS', 0);
    await post(add());
    await post(999999);
    expect(rows()).toHaveLength(0);
  });

  test('ضغطتان متتاليتان: طلب واحد فقط', async () => {
    const id = add();
    await Promise.all([post(id), post(id)]);
    expect(rows()).toHaveLength(1);
  });

  test('بلا CSRF: مرفوض بلا طلب', async () => {
    const id = add();
    const r = await post(id, false);
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(rows()).toHaveLength(0);
  });
});
