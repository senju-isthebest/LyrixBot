'use strict';
const register = require('../dashboard/routes/admin/appeals-watchlist');

function setup({ unban }) {
  const handlers = {};
  const router = { get: (p, h) => { handlers['GET ' + p] = h; }, post: (p, h) => { handlers['POST ' + p] = h; } };
  const state = { status: 'pending', reverted: 0 };
  const db = {
    getBanAppealById: () => ({ id: 5, guild_id: 'G1', user_id: 'U1' }),
    resolveBanAppeal: () => { if (state.status !== 'pending') return false; state.status = 'approved'; return true; },
    revertBanAppealClaim: () => { state.reverted++; state.status = 'pending'; return true; },
  };
  const flashes = [];
  register(router, { db, discordApi: { removeGuildBan: unban }, setFlash: (_r, type, msg) => flashes.push({ type, msg }) });
  const req = { params: { id: '5' }, body: {}, guildId: 'G1', session: { user: { id: 'MOD' } } };
  const res = { locals: { t: () => 'Error ID' }, redirect: jest.fn() };
  return { run: () => handlers['POST /admin/appeals/:id/approve'](req, res), state, flashes, res };
}

let errSpy;
beforeEach(() => { errSpy = jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => errSpy.mockRestore());

test('نجاح الفك ⇒ approved ونجاح', async () => {
  const s = setup({ unban: async () => {} });
  await s.run();
  expect(s.state.status).toBe('approved');
  expect(s.flashes[0].type).toBe('success');
});
test('404 (غير محظور أصلاً) يُعدّ نجاحاً', async () => {
  const s = setup({ unban: async () => { throw Object.assign(new Error('x'), { statusCode: 404 }); } });
  await s.run();
  expect(s.state.status).toBe('approved');
  expect(s.flashes[0].type).toBe('success');
});
test('فشل الفك ⇒ تراجع إلى pending + رسالة خطأ برمز مرجعي، لا نجاح كاذب', async () => {
  const s = setup({ unban: async () => { throw Object.assign(new Error('boom'), { statusCode: 500 }); } });
  await s.run();
  expect(s.state.status).toBe('pending');
  expect(s.state.reverted).toBe(1);
  expect(s.flashes[0].type).toBe('error');
  expect(s.flashes[0].msg).toMatch(/\[Error ID: [0-9a-f]{8}\]/);
});
test('نقر مزدوج: الثاني لا ينفّذ فك الحظر مرة أخرى', async () => {
  const unban = jest.fn(async () => {});
  const s = setup({ unban });
  await s.run(); await s.run();
  expect(unban).toHaveBeenCalledTimes(1);
});
