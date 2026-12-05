const fs = require('fs');
const path = require('path');
const ejs = require('ejs');
const express = require('express');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { TIER } = require('../dashboard/services/rbac');

describe('مسارات /admin/mod-actions (HTTP حقيقي)', () => {
  let db, tmpPath, server, base;
  const sessions = new Map(); // جلسة ثابتة بين الطلبات لقراءة الـ flash
  let lastLocals;

  beforeAll(async () => {
    ({ db, tmpPath } = freshTestDb());
    const app = express();
    app.use((req, res, next) => {
      const sid = req.headers['x-sid'] || 'default';
      if (!sessions.has(sid)) sessions.set(sid, {});
      const s = sessions.get(sid);
      Object.assign(s, {
        user: { id: '900000000000000001', username: 'dashAdmin' }, csrfToken: 'tok',
        tierCache: { at: Date.now(), guildId: 'guildA', data: { tier: TIER.ADMIN, member: { roles: [] }, isAdmin: true, isStaff: true } },
      });
      req.session = s;
      req.guildId = 'guildA';
      res.locals.t = k => k;
      res.render = (view, locals) => { lastLocals = { view, ...locals }; res.json({ view }); };
      next();
    });
    app.use('/', require('../dashboard/routes/admin'));
    await new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  });
  afterAll(async () => { server.closeAllConnections?.(); await new Promise(r => server.close(r)); cleanupTestDb(tmpPath); });
  beforeEach(() => { db.db.prepare('DELETE FROM mod_action_requests').run(); db.db.prepare('DELETE FROM temp_bans').run(); sessions.clear(); lastLocals = null; });

  const post = (p, body = {}, sid = 'default') => fetch(base + p, {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-sid': sid },
    body: new URLSearchParams({ _csrf: 'tok', ...body }).toString(),
  });
  const flash = (sid = 'default') => sessions.get(sid)?.flash;
  const rows = () => db.db.prepare('SELECT * FROM mod_action_requests ORDER BY id').all();
  const TARGET = '123456789012345678';

  describe('GET', () => {
    test('يعرض طلبات وحظر مؤقت هذا السيرفر فقط', async () => {
      db.createModActionRequest({ guildId: 'guildA', actorId: 'a', action: 'warn', targetUserId: 'tA' });
      db.createModActionRequest({ guildId: 'guildB', actorId: 'b', action: 'warn', targetUserId: 'tB' });
      db.createTempBan('guildA', 'uA', Date.now() + 1e6, 'm', 'r');
      db.createTempBan('guildB', 'uB', Date.now() + 1e6, 'm', 'r');
      expect((await fetch(`${base}/admin/mod-actions`)).status).toBe(200);
      expect(lastLocals.view).toBe('admin/mod-actions');
      expect(lastLocals.requests.map(r => r.target_user_id)).toEqual(['tA']);
      expect(lastLocals.tempBans.map(b => b.user_id)).toEqual(['uA']);
      expect(lastLocals.actions).toEqual(['warn', 'timeout', 'untimeout', 'kick', 'ban', 'unban']);
    });
  });

  describe('POST submit — التحقق', () => {
    test.each([
      [{ action: 'nuke', target: TARGET }, 'invalidAction'],
      [{ action: 'warn', target: 'not-an-id' }, 'invalidTarget'],
      [{ action: 'warn', target: '' }, 'invalidTarget'],
      [{ action: 'warn', target: '900000000000000001' }, 'self'],
      [{ action: 'timeout', target: TARGET }, 'durationRequired'],
      [{ action: 'timeout', target: TARGET, duration: 'غدا' }, 'durationInvalid'],
      [{ action: 'timeout', target: TARGET, duration: '30s' }, 'durationInvalid'],
      [{ action: 'timeout', target: TARGET, duration: '29d' }, 'durationInvalid'],
      [{ action: 'ban', target: TARGET, duration: '400d' }, 'durationInvalid'],
      [{ action: 'ban', target: TARGET, duration: 'abc' }, 'durationInvalid'],
    ])('%j → رفض (%s) بلا أي طلب', async (body, key) => {
      const res = await post('/admin/mod-actions/submit', body);
      expect(res.status).toBe(302);
      expect(flash()).toMatchObject({ type: 'error', message: `admin.modActions.flash.${key}` });
      expect(rows()).toHaveLength(0);
    });

    test('بدون توكن CSRF: 403 ولا طلب', async () => {
      const res = await fetch(`${base}/admin/mod-actions/submit`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `action=warn&target=${TARGET}` });
      expect(res.status).toBe(403);
      expect(rows()).toHaveLength(0);
    });
  });

  describe('POST submit — التسجيل', () => {
    test('warn صالح: طلب pending بالمنفّذ والسيرفر الصحيحين، والسبب مقصوص ≤ 900', async () => {
      await post('/admin/mod-actions/submit', { action: 'warn', target: TARGET, reason: 'س'.repeat(6000) });
      expect(flash()).toMatchObject({ type: 'success', message: 'admin.modActions.flash.queued' });
      const [r] = rows();
      expect(r).toMatchObject({ guild_id: 'guildA', actor_id: '900000000000000001', action: 'warn', target_user_id: TARGET, status: 'pending', delete_days: 0 });
      expect(r.reason.length).toBeLessThanOrEqual(900);
    });
    test('منشن <@!id> يُقبل ويُستخرج الآيدي', async () => {
      await post('/admin/mod-actions/submit', { action: 'kick', target: `<@!${TARGET}>` });
      expect(rows()[0].target_user_id).toBe(TARGET);
    });
    test('timeout بمدة صالحة تُحفظ؛ ban مؤقت بمدة؛ ban دائم بلا مدة؛ المدة تُتجاهل لغير timeout/ban', async () => {
      await post('/admin/mod-actions/submit', { action: 'timeout', target: TARGET, duration: '30m' });
      await post('/admin/mod-actions/submit', { action: 'ban', target: '223456789012345678', duration: '7d', delete_days: '3' });
      await post('/admin/mod-actions/submit', { action: 'ban', target: '323456789012345678' });
      await post('/admin/mod-actions/submit', { action: 'warn', target: '423456789012345678', duration: '7d' });
      const r = rows();
      expect(r.map(x => x.duration_input)).toEqual(['30m', '7d', null, null]);
      expect(r[1].delete_days).toBe(3);
    });
    test('delete_days يُقيَّد 0-7 وللحظر فقط', async () => {
      await post('/admin/mod-actions/submit', { action: 'ban', target: TARGET, delete_days: '99' });
      await post('/admin/mod-actions/submit', { action: 'kick', target: '223456789012345678', delete_days: '5' });
      expect(rows().map(x => x.delete_days)).toEqual([7, 0]);
    });
    test('ضغطتان متتاليتان لنفس الإجراء/العضو: طلب واحد والثانية "مكرر"', async () => {
      await post('/admin/mod-actions/submit', { action: 'ban', target: TARGET });
      await post('/admin/mod-actions/submit', { action: 'ban', target: TARGET });
      expect(rows()).toHaveLength(1);
      expect(flash()).toMatchObject({ type: 'error', message: 'admin.modActions.flash.duplicate' });
    });
    test('السقف: 50 معلّقاً بالسيرفر ثم "ممتلئ"', async () => {
      for (let i = 0; i < 50; i++) db.createModActionRequest({ guildId: 'guildA', actorId: 'x', action: 'warn', targetUserId: `t${i}` });
      await post('/admin/mod-actions/submit', { action: 'kick', target: TARGET });
      expect(flash()).toMatchObject({ message: 'admin.modActions.flash.full' });
      expect(rows()).toHaveLength(50);
    });
  });

  describe('POST رفع حظر مؤقت الآن', () => {
    test('حظر نشط لهذا السيرفر: يسجّل طلب unban للعضو', async () => {
      const id = db.createTempBan('guildA', TARGET, Date.now() + 1e6, 'm', 'r');
      await post(`/admin/mod-actions/tempbans/${id}/unban`);
      expect(flash()).toMatchObject({ type: 'success', message: 'admin.modActions.flash.unbanQueued' });
      expect(rows()[0]).toMatchObject({ guild_id: 'guildA', action: 'unban', target_user_id: TARGET, actor_id: '900000000000000001' });
    });
    test('حظر مؤقت لسيرفر آخر: notFound ولا طلب (ملكية)', async () => {
      const id = db.createTempBan('guildB', TARGET, Date.now() + 1e6, 'm', 'r');
      await post(`/admin/mod-actions/tempbans/${id}/unban`);
      expect(flash()).toMatchObject({ type: 'error', message: 'admin.modActions.flash.notFound' });
      expect(rows()).toHaveLength(0);
    });
    test('غير نشط أو غير موجود أو معرّف تالف: notFound', async () => {
      const done = db.createTempBan('guildA', TARGET, Date.now() + 1e6, 'm', 'r'); db.finishTempBan(done, 'expired');
      for (const id of [done, 99999, 'abc']) {
        await post(`/admin/mod-actions/tempbans/${id}/unban`);
        expect(flash().message).toBe('admin.modActions.flash.notFound');
      }
      expect(rows()).toHaveLength(0);
    });
    test('ضغطتان: طلب واحد', async () => {
      const id = db.createTempBan('guildA', TARGET, Date.now() + 1e6, 'm', 'r');
      await post(`/admin/mod-actions/tempbans/${id}/unban`);
      await post(`/admin/mod-actions/tempbans/${id}/unban`);
      expect(rows()).toHaveLength(1);
      expect(flash().message).toBe('admin.modActions.flash.duplicate');
    });
  });
});

describe('عرض mod-actions.ejs (EJS حقيقي)', () => {
  const VIEW = 'dashboard/views/admin/mod-actions.ejs';
  const locales = Object.fromEntries(['en', 'ar', 'fr'].map(l => [l, JSON.parse(fs.readFileSync(`dashboard/locales/${l}.json`, 'utf8'))]));
  const ACTIONS = ['warn', 'timeout', 'untimeout', 'kick', 'ban', 'unban'];
  const render = (lang, extra = {}) => {
    const src = fs.readFileSync(VIEW, 'utf8').replace(/<%- include\([^)]*\) %>/g, '');
    const t = k => (locales[lang][k] !== undefined ? locales[lang][k] : `MISSING:${k}`);
    return ejs.render(src, {
      t, csrfToken: 'x', actions: ACTIONS,
      requests: ['pending', 'processing', 'done', 'failed', 'denied'].map((status, i) => ({ id: i + 1, created_at: '2026-10-01 10:00:00', action: ACTIONS[i], duration_input: i === 1 ? '30m' : null, target_user_id: '123', actor_id: '456', status, result_text: 'Case #1' })),
      tempBans: ['active', 'expired', 'revoked', 'superseded', 'failed'].map((status, i) => ({ id: i + 1, user_id: '123', expires_at: Date.UTC(2026, 9, 8, 12, 0), banned_by: '456', status, attempts: status === 'active' ? 2 : 0 })),
      ...extra,
    });
  };

  test('كل مفتاح t() ثابت بالملف موجود بـ EN/AR/FR', () => {
    const keys = [...fs.readFileSync(VIEW, 'utf8').matchAll(/\bt\('([^']+)'\)/g)].map(m => m[1]);
    const missing = [];
    for (const l of Object.keys(locales)) for (const k of keys) if (locales[l][k] === undefined) missing.push(`${l}:${k}`);
    expect(missing).toEqual([]);
  });
  test('المفاتيح الديناميكية (أنواع الإجراء وحالات الطلب والحظر المؤقت) موجودة بالثلاث لغات', () => {
    const keys = [...ACTIONS.map(a => `admin.modActions.action.${a}`), ...['pending', 'processing', 'done', 'failed', 'denied'].map(s => `admin.modActions.status.${s}`), ...['active', 'expired', 'revoked', 'superseded', 'failed'].map(s => `admin.modActions.tb.${s}`)];
    const missing = [];
    for (const l of Object.keys(locales)) for (const k of keys) if (locales[l][k] === undefined) missing.push(`${l}:${k}`);
    expect(missing).toEqual([]);
  });
  test.each(['en', 'ar', 'fr'])('الرندر بـ %s بلا مفتاح ناقص', lang => {
    expect(render(lang)).not.toMatch(/MISSING:/);
  });
  test('بلا تسريب لغات: الإنجليزي بلا عربي، والعربي بلا كلمات الواجهة الإنجليزية', () => {
    const strip = h => h.replace(/<style[\s\S]*?<\/style>/g, '');
    expect(strip(render('en')).replace(/<[^>]*>/g, ' ')).not.toMatch(/[\u0600-\u06FF]/);
    const ar = strip(render('ar')).replace(/<[^>]*>/g, ' ');
    expect(ar).not.toMatch(/Moderation Actions|Queue action|Recent requests|Temporary bans/);
  });
  test('XSS: نص النتيجة والمدة محمية بالهروب', () => {
    const html = render('en', {
      requests: [{ id: 1, created_at: 'x', action: 'warn', duration_input: '<img src=x onerror=alert(1)>', target_user_id: '1', actor_id: '2', status: 'failed', result_text: '<script>alert("pwn")</script>' }],
    });
    expect(html).not.toContain('<script>alert("pwn")</script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<img src=x');
  });
  test('نماذج الإرسال تحمل توكن CSRF، وتأكيد (data-confirm) للإرسال ولرفع الحظر', () => {
    const html = render('en');
    expect((html.match(/name="_csrf"/g) || []).length).toBeGreaterThanOrEqual(2);
    expect((html.match(/data-confirm-title=/g) || []).length).toBeGreaterThanOrEqual(2);
  });
  test('زر "رفع الآن" فقط للحظر النشط', () => {
    const html = render('en');
    expect((html.match(/tempbans\/\d+\/unban/g) || []).length).toBe(1);
  });
  test('حالة فارغة', () => {
    const html = render('en', { requests: [], tempBans: [] });
    expect(html).toContain(locales.en['admin.modActions.noRequests']);
    expect(html).toContain(locales.en['admin.modActions.noTempBans']);
  });
});
