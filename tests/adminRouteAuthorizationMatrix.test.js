const express = require('express');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { TIER } = require('../dashboard/services/rbac');

const SUPER_SEGMENTS = [
  'system-config', 'panels', 'automod-custom', 'webhooks', 'bot-profile', 'job-health',
  'data-retention', 'clone-settings', 'antiraid', 'confessions', 'backup', 'server-backup',
  'api-keys', 'rss-feeds', 'stream-watchers', 'integrations-health', 'maintenance',
  'status-rotation', 'redeem-codes', 'payment-gateways', 'emojis',
  'automations',
  'application-types',
  'templates',
];

const ORDINARY_SEGMENTS = [
  '', 'setup-wizard', 'commands', 'suggestions', 'tickets', 'giveaways', 'starboard', 'autoresponders',
  'polls', 'birthdays', 'temproles', 'levelroles', 'welcome', 'audit-log', 'applications', 'points',
  'form-builder', 'automod', 'moderation', 'invites', 'stat-channels', 'promotion-tiers', 'shop',
  'announcements', 'slowmode-automation', 'cases', 'analytics', 'command-usage', 'custom-commands',
  'inbox', 'search', 'appeals', 'watchlist', 'canned-responses', 'sticky-messages', 'join-to-create',
  'style-guide',
  'member-timeline',
  'quests',
  'staff-notes', 'stickers', 'mod-actions',
];

const IDENTITIES = {
  anon: null,
  guest: { tier: TIER.GUEST, member: null },
  member: { tier: TIER.MEMBER, member: { roles: [] } },
  staff: { tier: TIER.STAFF, member: { roles: [] } },
  ordinaryAdmin: { tier: TIER.ADMIN, member: { roles: ['someRole'] } },
  superAdmin: { tier: TIER.ADMIN, member: { roles: ['superRole'] } },
};

describe('مصفوفة التفويض الكاملة لراوتر /admin (رفض افتراضي)', () => {
  let db, tmpPath, server, base, routes;

  beforeAll(async () => {
    ({ db, tmpPath } = freshTestDb());
    require('../utils/configResolver').setConfig('guildA', 'SUPER_ADMIN_ROLE_IDS', ['superRole']);
    const router = require('../dashboard/routes/admin');
    routes = router.stack.filter(l => l.route).map(l => ({
      method: Object.keys(l.route.methods)[0].toUpperCase(),
      path: l.route.path,
    }));

    const app = express();
    app.use((req, res, next) => {
      const who = IDENTITIES[req.headers['x-test-identity'] || 'anon'];
      req.session = who
        ? { user: { id: 'u1', username: 't' }, csrfToken: 'tok',
            tierCache: { at: Date.now(), guildId: 'guildA', data: { ...who, isAdmin: who.tier === TIER.ADMIN, isStaff: who.tier !== TIER.MEMBER && who.tier !== TIER.GUEST } } }
        : {};
      req.guildId = 'guildA';
      res.locals.t = k => k;
      res.render = view => res.status(res.statusCode).send(`render:${view}`);
      next();
    });
    app.use('/', router);
    await new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  });
  afterAll(async () => { await new Promise(r => server.close(r)); cleanupTestDb(tmpPath); });

  const concrete = p => p.replace(/:[A-Za-z_]+/g, '1');
  const call = (identity, method, path, { csrf = true } = {}) => fetch(`${base}${path}`, {
    method, redirect: 'manual',
    headers: { 'x-test-identity': identity, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: method === 'POST' ? (csrf ? '_csrf=tok' : '') : undefined,
  });
  const segmentOf = p => p.split('/')[2] || '';

  test('الراوتر يسجّل مسارات فعلاً (حماية من فحص فارغ)', () => {
    expect(routes.length).toBeGreaterThan(100);
  });

  test('كل مسار تحت /admin — لا مسار يتفلّت من الحراسة المركزية', () => {
    const outside = routes.filter(r => typeof r.path !== 'string' || !r.path.startsWith('/admin'));
    expect(outside).toEqual([]);
  });

  test('كل قسم /admin/<x> مصنَّف صراحةً (SUPER أو ORDINARY) — قسم جديد يتطلب قراراً واعياً', () => {
    const known = new Set([...SUPER_SEGMENTS, ...ORDINARY_SEGMENTS]);
    const unclassified = [...new Set(routes.map(r => segmentOf(r.path)))].filter(s => !known.has(s));
    expect(unclassified).toEqual([]);
    expect(SUPER_SEGMENTS.filter(s => ORDINARY_SEGMENTS.includes(s))).toEqual([]);
  });

  test('مجهول: كل مسار يعيد توجيه لتسجيل الدخول (لا 200 ولا تسريب)', async () => {
    const bad = [];
    for (const r of routes) {
      const res = await call('anon', r.method, concrete(r.path));
      if (res.status !== 302 || !String(res.headers.get('location')).includes('/auth/discord')) bad.push(`${r.method} ${r.path} → ${res.status}`);
    }
    expect(bad).toEqual([]);
  });

  test.each(['guest', 'member', 'staff'])('%s: كل مسار GET/POST يُرفض 403', async (who) => {
    const bad = [];
    for (const r of routes) {
      const res = await call(who, r.method, concrete(r.path));
      if (res.status !== 403) bad.push(`${r.method} ${r.path} → ${res.status}`);
    }
    expect(bad).toEqual([]);
  });

  test('أدمن عادي: كل قسم حسّاس (SUPER) يُرفض 403 بكل مساراته', async () => {
    const bad = [];
    for (const r of routes.filter(r => SUPER_SEGMENTS.includes(segmentOf(r.path)))) {
      const res = await call('ordinaryAdmin', r.method, concrete(r.path));
      if (res.status !== 403) bad.push(`${r.method} ${r.path} → ${res.status}`);
    }
    expect(bad).toEqual([]);
  });

  test('مشرف أعلى: POST بلا توكن CSRF يُرفض 403 على كل مسار POST (المعالج ما يشتغل)', async () => {
    const bad = [];
    for (const r of routes.filter(r => r.method === 'POST')) {
      const res = await call('superAdmin', 'POST', concrete(r.path), { csrf: false });
      if (res.status !== 403) bad.push(`${r.path} → ${res.status}`);
    }
    expect(bad).toEqual([]);
  });

  test('التفاف على المسار: حروف كبيرة أو ترميز % لا يتجاوز بوابة المشرف الأعلى', async () => {
    const upper = await call('ordinaryAdmin', 'GET', '/ADMIN/BACKUP');
    expect(upper.status).toBe(403);
    const encoded = await call('ordinaryAdmin', 'GET', '/admin/%62ackup');
    expect(encoded.status).not.toBe(200);
  });

  test('مسار /admin غير موجود: المجهول يُحوَّل لتسجيل الدخول (ما نكشف وجود/عدم وجود المسار)', async () => {
    const res = await call('anon', 'GET', '/admin/does-not-exist');
    expect(res.status).toBe(302);
  });
});
