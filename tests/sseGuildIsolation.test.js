const http = require('http');
const express = require('express');

const { TIER } = require('../dashboard/services/rbac');
const { broadcast } = require('../dashboard/services/sse');

function startApp({ guildId, tier }) {
  const app = express();
  app.use((req, res, next) => {
    req.session = { user: { id: 'u1' } };
    req.guildId = guildId;
    req.userTier = { tier };
    res.render = (view) => res.send(String(view));
    next();
  });
  app.use('/api', require('../dashboard/routes/api'));
  return new Promise(resolve => {
    const server = app.listen(0, () => resolve({ server, port: server.address().port }));
  });
}

function connect(port) {
  return new Promise((resolve, reject) => {
    const req = http.get({ port, path: '/api/stream' }, res => {
      const chunks = [];
      res.on('data', d => chunks.push(d.toString()));
      resolve({ res, req, received: () => chunks.join('') });
    });
    req.on('error', reject);
  });
}
const tick = (ms = 80) => new Promise(r => setTimeout(r, ms));

describe('SSE — عزل السيرفرات', () => {
  let a, b, member;
  beforeAll(async () => {
    a = await startApp({ guildId: 'guildA', tier: TIER.ADMIN });
    b = await startApp({ guildId: 'guildB', tier: TIER.STAFF });
    member = await startApp({ guildId: 'guildA', tier: TIER.MEMBER });
  });
  afterAll(() => Promise.all([a, b, member].map(x => new Promise(r => x.server.close(r)))));

  test('العضو العادي ما يقدر يشترك بالبث (403)', async () => {
    const status = await new Promise(resolve => http.get({ port: member.port, path: '/api/stream' }, r => { resolve(r.statusCode); r.destroy(); }));
    expect(status).toBe(403);
  });

  test('إشعار سيرفر A يوصل لعملاء A فقط ولا يوصل لعميل سيرفر B', async () => {
    const ca = await connect(a.port);
    const cb = await connect(b.port);
    await tick();
    expect(broadcast('notification', { title: 'ticket-A' }, 'guildA')).toBe(1);
    await tick();
    expect(ca.received()).toContain('ticket-A');
    expect(cb.received()).not.toContain('ticket-A');
    ca.req.destroy(); cb.req.destroy();
  });

  test('بدون guildId ما نبث لأحد (fail-closed)', async () => {
    const ca = await connect(a.port);
    await tick();
    expect(broadcast('notification', { title: 'leak' })).toBe(0);
    expect(broadcast('notification', { title: 'leak' }, '')).toBe(0);
    await tick();
    expect(ca.received()).not.toContain('leak');
    ca.req.destroy();
  });
});
