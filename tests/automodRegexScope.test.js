const express = require('express');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { TIER } = require('../dashboard/services/rbac');
const { validateSafeRegex, safeRegexTest } = require('../utils/automodRegex');

describe('validateSafeRegex', () => {
  test.each([
    ['(a+)+$', 'nested_quantifier'], ['(a|aa)+', 'nested_quantifier'], ['(a*)*', 'nested_quantifier'], ['(?:a+)+', 'nested_quantifier'],
    ['(a)\\1', 'backreference'], ['(?=a)', 'lookaround'], ['(?<!a)b', 'lookaround'],
    ['a*a*a*', 'too_many_quantifiers'], ['a{1,1000}', 'repeat_too_large'],
    ['x'.repeat(101), 'too_long'], ['(', 'syntax'], ['', 'empty'],
  ])('يرفض %s (%s)', (p, reason) => expect(validateSafeRegex(p)).toEqual({ ok: false, reason }));
  test.each(['free\\s*nitro', '(?:ab)+', '^h[a-z]{2,5}llo$', 'https?://\\S+\\.(ru|cn)', '[(a+)+]'])('يقبل %s', p => expect(validateSafeRegex(p).ok).toBe(true));
  test('النمط الخبيث لا يُنفَّذ أبداً: يرجع false فوراً (لا تجميد)', () => {
    const t0 = Date.now();
    expect(safeRegexTest('(a+)+$', 'a'.repeat(40) + '!')).toBe(false);
    expect(Date.now() - t0).toBeLessThan(200);
  });
  test('المطابقة غير حساسة للحالة والنص يُقصّ لـ MAX_INPUT', () => {
    expect(safeRegexTest('free\\s*nitro', 'GET FREE   Nitro')).toBe(true);
    expect(safeRegexTest('needle', 'x'.repeat(400) + 'needle')).toBe(false);
  });
});

describe('customAutomod: regex_match + نطاق القناة', () => {
  let db, tmpPath, automod;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); automod = require('../utils/customAutomod'); });
  afterEach(() => cleanupTestDb(tmpPath));
  const rule = (config) => ({ config });
  const m = (id, parentId) => ({ channel: { id, parentId } });

  test('include: فقط القنوات المحددة (والثريد يتبع قناته الأم)', () => {
    const r = rule({ channelMode: 'include', channelIds: ['111'] });
    expect(automod._inScope(r, m('111'))).toBe(true);
    expect(automod._inScope(r, m('222'))).toBe(false);
    expect(automod._inScope(r, m('333', '111'))).toBe(true);
  });
  test('exclude: كل القنوات عدا المحددة', () => {
    const r = rule({ channelMode: 'exclude', channelIds: ['111'] });
    expect(automod._inScope(r, m('111'))).toBe(false);
    expect(automod._inScope(r, m('222'))).toBe(true);
    expect(automod._inScope(r, m('333', '111'))).toBe(false);
  });
  test('include بلا قنوات يفشل مغلقاً؛ بدون نطاق = الكل', () => {
    expect(automod._inScope(rule({ channelMode: 'include', channelIds: [] }), m('1'))).toBe(false);
    expect(automod._inScope(rule({}), m('1'))).toBe(true);
    expect(automod._inScope(rule({ channelMode: 'all' }), m('1'))).toBe(true);
  });

  function message(content, channelId) {
    return {
      guild: { id: 'guildA' }, author: { id: 'u1', bot: false }, content, member: { permissions: { has: () => false }, roles: { cache: { some: () => false } } },
      channel: { id: channelId, send: jest.fn(() => Promise.resolve({ delete: () => Promise.resolve() })) },
      mentions: { users: { size: 0 }, roles: { size: 0 } }, delete: jest.fn(() => Promise.resolve()), client: { user: {} },
    };
  }
  test('تنفيذ كامل: regex داخل النطاق يحذف، خارجه لا، وقاعدة سيرفر آخر لا تؤثر', async () => {
    db.addCustomAutomodRule('guildA', 'regex_match', { pattern: 'free\\s*nitro', channelMode: 'include', channelIds: ['111'] }, 'delete', null, []);
    db.addCustomAutomodRule('guildB', 'regex_match', { pattern: 'hello' }, 'delete', null, []);
    const inside = message('FREE nitro here', '111');
    expect(await automod.checkCustomAutomod(inside)).toBe(true);
    expect(inside.delete).toHaveBeenCalled();
    const outside = message('FREE nitro here', '999');
    expect(await automod.checkCustomAutomod(outside)).toBe(false);
    expect(outside.delete).not.toHaveBeenCalled();
    expect(await automod.checkCustomAutomod(message('hello', '111'))).toBe(false); // قاعدة guildB
  });
  test('نمط خبيث مخزّن مباشرة بالقاعدة (تجاوز اللوحة) لا يجمّد ولا يطابق', async () => {
    db.addCustomAutomodRule('guildA', 'regex_match', { pattern: '(a+)+$' }, 'delete', null, []);
    const t0 = Date.now();
    expect(await automod.checkCustomAutomod(message('a'.repeat(40) + '!', '1'))).toBe(false);
    expect(Date.now() - t0).toBeLessThan(200);
  });
});

describe('/admin/automod-custom/add: regex + نطاق (HTTP)', () => {
  let db, tmpPath, server, base, channels;
  const sessions = new Map();
  beforeAll(async () => {
    ({ db, tmpPath } = freshTestDb());
    const ctxMod = require('../dashboard/services/discordApi');
    channels = [{ id: '10000000000000001' }];
    jest.spyOn(ctxMod, 'getGuildChannels').mockImplementation(async () => { if (channels === null) throw new Error('down'); return channels; });
    const app = express();
    app.use((req, res, next) => {
      if (!sessions.has('s')) sessions.set('s', {});
      const s = sessions.get('s');
      Object.assign(s, { user: { id: '900000000000000001', username: 'dash' }, csrfToken: 'tok', tierCache: { at: Date.now(), guildId: 'guildA', data: { tier: TIER.ADMIN, member: { roles: [] }, isAdmin: true, isStaff: true } } });
      req.session = s; req.guildId = 'guildA'; res.locals.t = k => k; res.render = (v, l) => res.json({ v, ...l });
      next();
    });
    app.use('/', require('../dashboard/routes/admin'));
    await new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  });
  afterAll(async () => { jest.restoreAllMocks(); server.closeAllConnections?.(); await new Promise(r => server.close(r)); cleanupTestDb(tmpPath); });
  beforeEach(() => { db.db.prepare('DELETE FROM automod_custom_rules').run(); sessions.clear(); channels = [{ id: '10000000000000001' }]; });
  const post = (body) => fetch(base + '/admin/automod-custom/add', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: 'tok', ...body }).toString() });
  const rules = () => db.getCustomAutomodRules('guildA');

  test('regex آمن يُحفظ؛ خبيث يُرفض', async () => {
    await post({ rule_type: 'regex_match', config_value: 'free\\s*nitro' });
    expect(rules()[0].config).toEqual({ pattern: 'free\\s*nitro' });
    await post({ rule_type: 'regex_match', config_value: '(a+)+$' });
    expect(rules()).toHaveLength(1);
    expect(sessions.get('s').flash.message || JSON.stringify(sessions.get('s').flash)).toContain('regexInvalid');
  });
  test('نطاق include بقناة من السيرفر يُحفظ', async () => {
    await post({ rule_type: 'invite_links', channel_mode: 'include', channel_ids: '10000000000000001' });
    expect(rules()[0].config).toEqual({ channelMode: 'include', channelIds: ['10000000000000001'] });
  });
  test('قناة من سيرفر آخر / معرّف غير صالح / فارغ تُرفض', async () => {
    await post({ rule_type: 'invite_links', channel_mode: 'exclude', channel_ids: '29999999999999999' });
    await post({ rule_type: 'invite_links', channel_mode: 'exclude', channel_ids: 'abc' });
    await post({ rule_type: 'invite_links', channel_mode: 'include', channel_ids: '' });
    expect(rules()).toHaveLength(0);
  });
  test('تعذّر جلب القنوات من ديسكورد: يفشل مغلقاً', async () => {
    channels = null;
    await post({ rule_type: 'invite_links', channel_mode: 'include', channel_ids: '10000000000000001' });
    expect(rules()).toHaveLength(0);
  });
});
