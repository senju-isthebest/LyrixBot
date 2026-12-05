const fs = require('fs');
const ejs = require('ejs');
const express = require('express');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { TIER } = require('../dashboard/services/rbac');

describe('/admin/automod-custom (HTTP حقيقي)', () => {
  let db, tmpPath, server, base;
  const sessions = new Map();
  beforeAll(async () => {
    ({ db, tmpPath } = freshTestDb());
    const app = express();
    app.use((req, res, next) => {
      if (!sessions.has('s')) sessions.set('s', {});
      const s = sessions.get('s');
      Object.assign(s, { user: { id: '900000000000000001', username: 'dash' }, csrfToken: 'tok', tierCache: { at: Date.now(), guildId: 'guildA', data: { tier: TIER.ADMIN, member: { roles: [] }, isAdmin: true, isStaff: true } } });
      req.session = s; req.guildId = 'guildA';
      res.locals.t = k => k;
      res.render = (view, locals) => res.json({ view, ...locals });
      next();
    });
    app.use('/', require('../dashboard/routes/admin'));
    await new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  });
  afterAll(async () => { server.closeAllConnections?.(); await new Promise(r => server.close(r)); cleanupTestDb(tmpPath); });
  beforeEach(() => { db.db.prepare('DELETE FROM automod_custom_rules').run(); sessions.clear(); });

  const post = (body, path = '/admin/automod-custom/add') => fetch(base + path, {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: 'tok', ...body }).toString(),
  });
  const rules = () => db.getCustomAutomodRules('guildA');
  const flash = () => sessions.get('s')?.flash;

  test('كلمات محظورة صحيحة: تُحفظ مطبّعة بلا تكرار مع matchMode', async () => {
    await post({ rule_type: 'banned_words', config_value: 'a, b،a\nc', match_mode: 'whole', action: 'delete' });
    expect(rules()).toHaveLength(1);
    expect(rules()[0].config).toEqual({ words: ['a', 'b', 'c'], matchMode: 'whole' });
  });
  test('matchMode غير معروف يصير contains', async () => {
    await post({ rule_type: 'banned_words', config_value: 'a', match_mode: 'zzz' });
    expect(rules()[0].config.matchMode).toBe('contains');
  });
  test.each([
    ['نوع غير معروف', { rule_type: 'nope' }],
    ['كلمات فارغة', { rule_type: 'banned_words', config_value: ' , ' }],
    ['كلمة طويلة', { rule_type: 'banned_words', config_value: 'x'.repeat(51) }],
    ['كلمات كثيرة', { rule_type: 'banned_words', config_value: Array.from({ length: 101 }, (_, i) => `w${i}`).join(',') }],
    ['عتبة صفر', { rule_type: 'mention_spam', config_value: '0' }],
    ['عتبة سالبة', { rule_type: 'repeated_spam', config_value: '-5' }],
    ['عتبة ضخمة', { rule_type: 'caps_spam', config_value: '100000' }],
    ['عتبة غير رقمية', { rule_type: 'caps_spam', config_value: 'abc' }],
    ['تايم آوت صفر', { rule_type: 'invite_links', action: 'timeout', timeout_minutes: '0' }],
    ['تايم آوت أكبر من 28 يوماً', { rule_type: 'invite_links', action: 'timeout', timeout_minutes: '99999' }],
    ['رتبة مستثناة ليست snowflake', { rule_type: 'invite_links', exempt_role_ids: 'abc' }],
  ])('رفض: %s — لا قاعدة تُنشأ', async (_n, body) => {
    await post(body);
    expect(rules()).toHaveLength(0);
    expect(flash().type).toBe('error');
  });
  test('قبول: تايم آوت 90 دقيقة ورتبة صحيحة وعتبة بالمدى', async () => {
    await post({ rule_type: 'mention_spam', config_value: '5', action: 'timeout', timeout_minutes: '90', exempt_role_ids: '123456789012345678' });
    expect(rules()[0]).toMatchObject({ action: 'timeout', timeout_ms: 90 * 60000, exempt_role_ids: ['123456789012345678'] });
    expect(rules()[0].config).toEqual({ threshold: 5 });
  });
  test('سقف 50 قاعدة لكل سيرفر، ولا يمنع سيرفراً آخر', async () => {
    for (let i = 0; i < 50; i++) db.addCustomAutomodRule('guildA', 'invite_links', {}, 'delete', null, []);
    await post({ rule_type: 'invite_links' });
    expect(rules()).toHaveLength(50);
    db.addCustomAutomodRule('guildB', 'invite_links', {}, 'delete', null, []);
    expect(db.getCustomAutomodRules('guildB')).toHaveLength(1);
  });
  test('تبديل/حذف قاعدة سيرفر آخر لا يغيّر شيئاً', async () => {
    const other = db.addCustomAutomodRule('guildB', 'invite_links', {}, 'delete', null, []);
    await post({}, `/admin/automod-custom/${other}/toggle`);
    await post({}, `/admin/automod-custom/${other}/remove`);
    const row = db.getCustomAutomodRules('guildB')[0];
    expect(row).toBeTruthy();
    expect(row.enabled).toBe(1);
  });
  test('بلا CSRF: مرفوض', async () => {
    const r = await fetch(base + '/admin/automod-custom/add', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'rule_type=invite_links' });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(rules()).toHaveLength(0);
  });
});

describe('عرض automod-custom-section.ejs (EJS حقيقي، 3 لغات)', () => {
  const src = fs.readFileSync(require('path').join(__dirname, '../dashboard/views/admin/automod-custom-section.ejs'), 'utf8').replace(/<%- include\([^)]*\) %>/g, '');
  const types = { banned_words: { label: 'x' }, invite_links: { label: 'y' }, caps_spam: { label: 'z' }, mention_spam: { label: 'w' }, repeated_spam: { label: 'v' } };
  for (const lang of ['en', 'ar', 'fr']) {
    test(`الرندر بـ ${lang} بلا مفتاح ناقص، والكلمات تُهرَّب (لا XSS)`, () => {
      const locales = JSON.parse(fs.readFileSync(require('path').join(__dirname, `../dashboard/locales/${lang}.json`), 'utf8'));
      const t = (k) => (locales[k] !== undefined ? locales[k] : `MISSING:${k}`);
      const html = ejs.render(src, { t, csrfToken: 'x', ruleTypes: types, rules: [{ id: 1, rule_type: 'banned_words', config: { words: ['<img src=x onerror=alert(1)>'], matchMode: 'whole' }, action: 'delete', enabled: 1, hit_count: 7, last_hit_at: '2026-10-07 10:00:00', timeout_ms: null }] });
      expect(html).not.toMatch(/MISSING:/);
      expect(html).not.toContain('<img src=x');
      expect(html).toContain('&lt;img');
      expect(html).toMatch(/>\s*7\s*</);
    });
  }
});
