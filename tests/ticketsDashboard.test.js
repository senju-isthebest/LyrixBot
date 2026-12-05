const fs = require('fs');
const ejs = require('ejs');
const express = require('express');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { TIER } = require('../dashboard/services/rbac');

describe('مسارات /admin/tickets (HTTP حقيقي)', () => {
  let db, tmpPath, server, base, cfg, lastLocals;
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
      res.render = (view, locals) => { lastLocals = { view, ...locals }; res.json({ view }); };
      next();
    });
    app.use('/', require('../dashboard/routes/admin'));
    await new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  });
  afterAll(async () => { server.closeAllConnections?.(); await new Promise(r => server.close(r)); cleanupTestDb(tmpPath); });
  beforeEach(() => {
    db.db.prepare('DELETE FROM tickets').run(); sessions.clear(); lastLocals = null;
    cfg.setConfig('guildA', 'TICKET_SLA_FIRST_RESPONSE_MINUTES', 0); // لا تلوّث بين الاختبارات (القاعدة مشتركة بالملف)
  });

  const add = (o = {}) => Number(db.db.prepare(`
    INSERT INTO tickets (guild_id, channel_id, user_id, status, priority, created_at, first_response_at, reopened_at, reopen_count)
    VALUES (?, ?, ?, ?, ?, datetime('now','localtime', ?),
      ${o.firstMin === undefined ? 'NULL' : "datetime('now','localtime', ?)"},
      ${o.reopenedAgoMin === undefined ? 'NULL' : "datetime('now','localtime', ?)"}, ?)
  `).run(...[o.guild || 'guildA', o.channel || `c${Math.random().toString(36).slice(2, 7)}`, o.user || 'u1', o.status || 'open', o.priority || 'normal', `-${o.createdMin ?? 10} minutes`,
    ...(o.firstMin === undefined ? [] : [`-${(o.createdMin ?? 10) - o.firstMin} minutes`]),
    ...(o.reopenedAgoMin === undefined ? [] : [`-${o.reopenedAgoMin} minutes`]), o.reopen || 0]).lastInsertRowid);
  const get = (q = '') => fetch(`${base}/admin/tickets${q}`);
  const post = (id, body = {}, csrf = true) => fetch(`${base}/admin/tickets/${id}/priority`, {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...(csrf ? { _csrf: 'tok' } : {}), ...body }).toString(),
  });
  const flash = () => sessions.get('s')?.flash;

  describe('GET', () => {
    test('تذاكر هذا السيرفر فقط، مع المقاييس والأولويات', async () => {
      add({ channel: 'a' }); add({ guild: 'guildB', channel: 'b' });
      expect((await get()).status).toBe(200);
      expect(lastLocals.view).toBe('admin/tickets');
      expect(lastLocals.tickets).toHaveLength(1);
      expect(lastLocals.priorities).toEqual(['low', 'normal', 'high', 'urgent']);
      expect(lastLocals.metrics.total).toBe(1);
      expect(lastLocals.priorityFilter).toBeNull();
    });
    test('فلتر الأولوية: صالح يُطبَّق، غير صالح يُتجاهل (لا حقن)', async () => {
      add({ priority: 'urgent', channel: 'a' }); add({ priority: 'low', channel: 'b' });
      await get('?priority=urgent');
      expect(lastLocals.tickets.map(t => t.priority)).toEqual(['urgent']);
      expect(lastLocals.priorityFilter).toBe('urgent');
      await get("?priority=' OR 1=1 --");
      expect(lastLocals.tickets).toHaveLength(2);
      expect(lastLocals.priorityFilter).toBeNull();
    });
    test('حقول SLA لكل تذكرة: دقائق أول رد، الانتظار، والتجاوز حسب الهدف', async () => {
      cfg.setConfig('guildA', 'TICKET_SLA_FIRST_RESPONSE_MINUTES', 30);
      add({ channel: 'fast', createdMin: 60, firstMin: 10 });
      add({ channel: 'slow', createdMin: 120, firstMin: 90 });
      add({ channel: 'wait', createdMin: 45 });
      add({ channel: 'new', createdMin: 5 });
      await get();
      const by = Object.fromEntries(lastLocals.tickets.map(t => [t.channel_id, t]));
      expect(Math.round(by.fast.firstResponseMinutes)).toBe(10);
      expect(by.fast.slaBreached).toBe(false);
      expect(Math.round(by.slow.firstResponseMinutes)).toBe(90);
      expect(by.slow.slaBreached).toBe(true);
      expect(by.wait.firstResponseMinutes).toBeNull();
      expect(Math.round(by.wait.waitingMinutes)).toBeGreaterThanOrEqual(45);
      expect(by.wait.slaBreached).toBe(true);
      expect(by.new.slaBreached).toBe(false);
      expect(lastLocals.metrics.slaBreached).toBe(2);
      expect(lastLocals.slaMinutes).toBe(30);
    });
    test('تذكرة أُعيد فتحها: زمن أول رد يُقاس من إعادة الفتح لا من الإنشاء الأصلي', async () => {
      cfg.setConfig('guildA', 'TICKET_SLA_FIRST_RESPONSE_MINUTES', 45);
      db.db.prepare(`INSERT INTO tickets (guild_id, channel_id, user_id, status, created_at, reopened_at, first_response_at, reopen_count)
        VALUES ('guildA', 'rp', 'u1', 'open', datetime('now','localtime','-600 minutes'), datetime('now','localtime','-60 minutes'), datetime('now','localtime','-30 minutes'), 1)`).run();
      await get();
      const tk = lastLocals.tickets[0];
      expect(Math.round(tk.firstResponseMinutes)).toBe(30);
      expect(tk.slaBreached).toBe(false);
    });
    test('بلا هدف SLA: لا تجاوز أبداً ومقياس التجاوز null', async () => {
      add({ channel: 'wait', createdMin: 100000 });
      await get();
      expect(lastLocals.tickets[0].slaBreached).toBe(false);
      expect(lastLocals.metrics.slaBreached).toBeNull();
    });
  });

  describe('POST /admin/tickets/:id/priority', () => {
    test('تغيير صالح لتذكرة هذا السيرفر', async () => {
      const id = add();
      await post(id, { priority: 'urgent' });
      expect(flash()).toMatchObject({ type: 'success', message: 'admin.tickets.flash.priorityUpdated' });
      expect(db.getTicketById(id).priority).toBe('urgent');
    });
    test('تذكرة سيرفر آخر: notFound ولا تغيير', async () => {
      const id = add({ guild: 'guildB' });
      await post(id, { priority: 'urgent' });
      expect(flash()).toMatchObject({ type: 'error', message: 'admin.tickets.flash.notFound' });
      expect(db.getTicketById(id).priority).toBe('normal');
    });
    test.each([['bogus'], [''], ['URGENT'], ["urgent'; DROP TABLE tickets;--"]])('أولوية غير صالحة (%j) ترفض', async (bad) => {
      const id = add();
      await post(id, { priority: bad });
      expect(flash()).toMatchObject({ type: 'error', message: 'admin.tickets.flash.invalidPriority' });
      expect(db.getTicketById(id).priority).toBe('normal');
      expect(db.db.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE name = 'tickets'").get().c).toBe(1);
    });
    test('تذكرة مغلقة: رفض', async () => {
      const id = add({ status: 'closed' });
      await post(id, { priority: 'high' });
      expect(flash()).toMatchObject({ message: 'admin.tickets.flash.closed' });
      expect(db.getTicketById(id).priority).toBe('normal');
    });
    test('معرّف غير موجود/تالف: notFound', async () => {
      for (const id of [99999, 'abc']) { await post(id, { priority: 'high' }); expect(flash().message).toBe('admin.tickets.flash.notFound'); }
    });
    test('بدون توكن CSRF: 403 ولا تغيير', async () => {
      const id = add();
      expect((await post(id, { priority: 'urgent' }, false)).status).toBe(403);
      expect(db.getTicketById(id).priority).toBe('normal');
    });
  });
});

describe('عرض tickets.ejs (EJS حقيقي)', () => {
  const VIEW = 'dashboard/views/admin/tickets.ejs';
  const locales = Object.fromEntries(['en', 'ar', 'fr'].map(l => [l, JSON.parse(fs.readFileSync(`dashboard/locales/${l}.json`, 'utf8'))]));
  const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
  const baseTicket = (o) => ({ id: 1, user_id: '123', status: 'open', priority: 'normal', claimed_by: null, created_at: '2026-10-01 10:00:00', reopen_count: 0, firstResponseMinutes: null, waitingMinutes: null, slaBreached: false, ...o });
  const render = (lang, extra = {}) => {
    const src = fs.readFileSync(VIEW, 'utf8').replace(/<%- include\([^)]*\) %>/g, '');
    const t = k => (locales[lang][k] !== undefined ? locales[lang][k] : `MISSING:${k}`);
    return ejs.render(src, {
      t, csrfToken: 'x', priorities: PRIORITIES, priorityFilter: null, slaMinutes: 30, reopenEnabled: false, latestRequests: new Map(),
      stats: { open: 2, closed: 1, total: 3 },
      metrics: { total: 3, avgFirstResponse: 42.5, avgResolution: 1500, awaitingFirstResponse: 1, slaBreached: 2, slaMinutes: 30, openByPriority: { low: 0, normal: 1, high: 1, urgent: 0 } },
      tickets: [
        baseTicket({ id: 1, priority: 'urgent', firstResponseMinutes: 12 }),
        baseTicket({ id: 2, status: 'claimed', priority: 'high', claimed_by: '77', waitingMinutes: 200, slaBreached: true, reopen_count: 2 }),
        baseTicket({ id: 3, status: 'closed', priority: 'low' }),
      ],
      ...extra,
    });
  };

  test('كل مفتاح t() ثابت بالملف موجود بـ EN/AR/FR، والديناميكية (الأولويات) كذلك', () => {
    const keys = [...fs.readFileSync(VIEW, 'utf8').matchAll(/\bt\('([^']+)'\)/g)].map(m => m[1]).concat(PRIORITIES.map(p => `admin.tickets.priority.${p}`));
    const missing = [];
    for (const l of Object.keys(locales)) for (const k of keys) if (locales[l][k] === undefined) missing.push(`${l}:${k}`);
    expect(missing).toEqual([]);
  });
  test.each(['en', 'ar', 'fr'])('الرندر بـ %s بلا مفتاح ناقص', lang => { expect(render(lang)).not.toMatch(/MISSING:/); });
  test('بلا تسريب لغات: الإنجليزي بلا عربي', () => {
    expect(render('en').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, ' ')).not.toMatch(/[\u0600-\u06FF]/);
  });
  test('نموذج تغيير الأولوية للتذاكر المفتوحة فقط، وبتوكن CSRF وlabel مرتبط', () => {
    const html = render('en');
    expect((html.match(/\/admin\/tickets\/\d+\/priority/g) || []).length).toBe(2); // 1 و2 فقط (3 مغلقة)
    expect(html).toContain('name="_csrf"');
    expect(html).toMatch(/<label class="sr-only" for="pr-1">/);
    expect(html).toContain('id="pr-1"');
    expect(html).not.toContain('id="pr-3"');
  });
  test('علامة SLA للمتجاوزة، "بالانتظار" لمن بلا رد، وعدّاد إعادة الفتح', () => {
    const html = render('en');
    expect(html).toContain(locales.en['admin.tickets.slaBreachedBadge']);
    expect(html).toContain(locales.en['admin.tickets.waiting']);
    expect(html).toContain('🔓×2');
  });
  test('بدون هدف SLA: رسالة "لا هدف" ولا شارات تجاوز', () => {
    const html = render('en', { slaMinutes: 0, metrics: { total: 1, avgFirstResponse: null, avgResolution: null, awaitingFirstResponse: 0, slaBreached: null, slaMinutes: null, openByPriority: { low: 0, normal: 0, high: 0, urgent: 0 } }, tickets: [baseTicket({})] });
    expect(html).toContain(locales.en['admin.tickets.slaOff']);
    expect(html).not.toContain(locales.en['admin.tickets.slaBreached']);
  });
  test('تنسيق الزمن: دقائق وساعات وأيام ورمز "—" عند عدم وجود بيانات', () => {
    const html = render('en', { metrics: { total: 1, avgFirstResponse: 45, avgResolution: 3000, awaitingFirstResponse: 0, slaBreached: null, slaMinutes: null, openByPriority: { low: 0, normal: 0, high: 0, urgent: 0 } }, tickets: [] });
    expect(html).toContain('45 min');
    expect(html).toContain('2.1 d');   // 3000 دقيقة ≈ 2.08 يوماً
    const none = render('en', { metrics: { total: 0, avgFirstResponse: null, avgResolution: null, awaitingFirstResponse: 0, slaBreached: null, slaMinutes: null, openByPriority: { low: 0, normal: 0, high: 0, urgent: 0 } }, tickets: [] });
    expect(none).toContain('<div class="num">—</div>');
  });
  test('الفلتر: الرابط الحالي aria-current، والحالة الفارغة', () => {
    const html = render('en', { priorityFilter: 'urgent', tickets: [] });
    expect(html).toMatch(/href="\/admin\/tickets\?priority=urgent" aria-current="page"/);
    expect(html).not.toMatch(/href="\/admin\/tickets" aria-current/);
    expect(html).toContain(locales.en['admin.tickets.noneYet']);
  });
  test('XSS: معرّف العضو يُهرَّب', () => {
    const html = render('en', { tickets: [baseTicket({ user_id: '<script>alert(1)</script>' })] });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('عرض tickets.ejs — زر إعادة الفتح', () => {
  const src = fs.readFileSync(require('path').join(__dirname, '../dashboard/views/admin/tickets.ejs'), 'utf8').replace(/<%- include\([^)]*\) %>/g, '');
  const render = (extra) => ejs.render(src, {
    t: (k) => k, csrfToken: 'x', priorities: ['low', 'normal', 'high', 'urgent'], priorityFilter: null, slaMinutes: 0,
    reopenEnabled: false, latestRequests: new Map(), fmtMinutes: (m) => `${m}m`,
    stats: { total: 1, open: 0, claimed: 0, closed: 1 },
    metrics: { total: 1, avgFirstResponse: null, avgResolution: null, awaitingFirstResponse: 0, slaBreached: null, slaMinutes: null, openByPriority: { low: 0, normal: 0, high: 0, urgent: 0 } },
    tickets: [{ id: 7, user_id: '1', status: 'closed', priority: 'normal', claimed_by: null, created_at: 'x', reopen_count: 0, firstResponseMinutes: null, waitingMinutes: null, slaBreached: false }],
    ...extra,
  });
  test('مخفي لو الميزة معطّلة', () => expect(render({})).not.toContain('/admin/tickets/7/reopen'));
  test('يظهر نموذج POST بتوكن CSRF للمغلقة لو مفعّلة', () => {
    const html = render({ reopenEnabled: true });
    expect(html).toMatch(/action="\/admin\/tickets\/7\/reopen"/);
    expect(html).toMatch(/name="_csrf" value="x"/);
  });
  test('طلب قيد التنفيذ: شارة بدل الزر؛ طلب فاشل: نتيجته مهرّبة (لا XSS)', () => {
    const pending = render({ reopenEnabled: true, latestRequests: new Map([[7, { status: 'pending' }]]) });
    expect(pending).not.toContain('/admin/tickets/7/reopen');
    expect(pending).toContain('admin.tickets.reopenPending');
    const failed = render({ reopenEnabled: true, latestRequests: new Map([[7, { status: 'failed', result_text: '<img src=x onerror=alert(1)>' }]]) });
    expect(failed).not.toContain('<img src=x');
    expect(failed).toContain('&lt;img');
  });
});
