'use strict';
let mockSuper = true;
jest.mock('../dashboard/middleware/superAdmin', () => ({ isSuperAdmin: () => mockSuper }));
const registerCustom = require('../dashboard/routes/admin/automod-custom');
const registerNative = require('../dashboard/routes/admin/automod');

function setup() {
  const h = {};
  const router = { get: (p, f) => { h['GET ' + p] = f; }, post: (p, f) => { h['POST ' + p] = f; } };
  const added = []; const flashes = [];
  const db = { countCustomAutomodRules: () => 0, addCustomAutomodRule: (...a) => added.push(a), getCustomAutomodRules: () => [{ id: 1 }], addActivityFeedEntry: () => {} };
  const ctx = { db, discordApi: { listAutoModRules: async () => [{ id: 'r', trigger_type: 4, enabled: true }] }, setFlash: (_r, type, msg) => flashes.push({ type, msg }) };
  registerCustom(router, ctx); registerNative(router, ctx);
  const res = () => ({ locals: { t: (k) => k }, redirect: jest.fn(), render: jest.fn(), status(c) { this.code = c; return this; } });
  return { h, added, flashes, res };
}
const add = (s, body) => { const r = s.res(); return s.h['POST /admin/automod-custom/add']({ body, guildId: 'G1', session: {} }, r).then(() => r); };

test('GET القديم يحوّل للصفحة الموحّدة', () => {
  const s = setup(); const r = s.res(); s.h['GET /admin/automod-custom']({ guildId: 'G1' }, r);
  expect(r.redirect.mock.calls[0][0]).toBe('/admin/automod?tab=custom');
});
test('emoji_spam: العتبة خارج [3,50] مرفوضة، وصحيحة تُحفظ', async () => {
  const s = setup();
  await add(s, { rule_type: 'emoji_spam', config_value: '2' });
  expect(s.flashes[0].msg).toBe('admin.automodCustom.flash.thresholdInvalid'); expect(s.added.length).toBe(0);
  await add(s, { rule_type: 'emoji_spam', config_value: '10' });
  expect(s.added[0][1]).toBe('emoji_spam'); expect(s.added[0][2]).toEqual({ threshold: 10 });
});
test('link_allowlist: يتطلب نطاقاً صالحاً', async () => {
  const s = setup();
  await add(s, { rule_type: 'link_allowlist', config_value: '' });
  expect(s.flashes[0].msg).toBe('admin.automodCustom.flash.allowlistRequired');
  await add(s, { rule_type: 'link_allowlist', config_value: 'not a domain!' });
  expect(s.flashes[1].msg).toBe('admin.automodCustom.flash.domainsInvalid');
  await add(s, { rule_type: 'link_allowlist', config_value: 'YouTube.com, example.org' });
  expect(s.added[0][2]).toEqual({ allowedDomains: ['youtube.com', 'example.org'] });
});
test('نوع مجهول مرفوض', async () => {
  const s = setup(); await add(s, { rule_type: 'nope' });
  expect(s.flashes[0].msg).toBe('admin.automodCustom.flash.invalidType');
});
test('تبويب custom: المشرف الأعلى يرى القواعد المخصّصة، والأدمن العادي 403 بلا استعلام', async () => {
  const s = setup(); let r = s.res();
  await s.h['GET /admin/automod']({ guildId: 'G1', query: { tab: 'custom' } }, r);
  expect(r.render.mock.calls[0][1].tab).toBe('custom'); expect(r.render.mock.calls[0][1].rules.length).toBe(1);
  mockSuper = false; r = s.res();
  await s.h['GET /admin/automod']({ guildId: 'G1', query: { tab: 'custom' } }, r);
  expect(r.code).toBe(403); expect(r.render.mock.calls[0][0]).toBe('errors/403');
  mockSuper = true;
});
test('التبويب الأصلي يعرض قواعد Discord بتسمية مترجمة ويخفي تبويب المخصّص عن غير المشرف', async () => {
  mockSuper = false; const s = setup(); const r = s.res();
  await s.h['GET /admin/automod']({ guildId: 'G1', query: {} }, r);
  const d = r.render.mock.calls[0][1];
  expect(d.rules[0].triggerLabel).toBe('admin.automod.trigger.4'); expect(d.canManageCustom).toBe(false);
  mockSuper = true;
});
