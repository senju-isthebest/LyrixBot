const express = require('express');
const path = require('path');
const fs = require('fs');
const ejs = require('ejs');
const { FEATURE_PAGES } = require('../utils/featurePages'); // بيانات صرفة: تُقرأ وقت تعريف الاختبارات

jest.mock('../dashboard/services/discordApi');
jest.mock('../utils/database', () => new Proxy({}, { get: (_t, key) => (key === '__esModule' ? false : jest.fn()) }));

const ROOT = path.join(__dirname, '..');
const ORIGIN = 'https://bot.example.com';
process.env.BASE_URL = ORIGIN;

function listen(app) {
  return new Promise(r => {
    const server = app.listen(0, () => r({ server, base: `http://127.0.0.1:${server.address().port}` }));
  });
}

const jsonLd = html =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));

describe('الصفحات العامة (SEO)', () => {
  let s, translate, getCommandCatalog, PUBLIC_COMMAND_DESCRIPTIONS;

  beforeAll(async () => {
    ({ translate } = require('../dashboard/middleware/i18n'));
    ({ getCommandCatalog } = require('../utils/commandCatalog'));
    ({ PUBLIC_COMMAND_DESCRIPTIONS } = require('../utils/publicCommandDescriptions'));

    const app = express();
    app.set('view engine', 'ejs');
    app.set('views', path.join(ROOT, 'dashboard', 'views'));
    app.use((req, res, next) => {
      req.guildId = 'guildA';
      req.lang = 'en';
      res.locals.lang = 'en';
      res.locals.dir = 'ltr';
      res.locals.currentUser = null;
      res.locals.csrfToken = 'test';
      res.locals.baseUrl = ORIGIN;
      res.locals.inviteUrl = 'https://discord.com/oauth2/authorize?client_id=123456789012345678';
      res.locals.supportUrl = 'https://discord.gg/example';
      res.locals.t = (key, vars) => translate('en', key, vars);
      next();
    });
    app.use('/', require('../dashboard/routes/public'));
    s = await listen(app);
  });

  afterAll(async () => {
    await new Promise(r => s.server.close(r));
  });

  const get = p => fetch(s.base + p);

  test('كل رابط في sitemap.xml (غير الرئيسية) يرجع 200 من الراوتر العام', async () => {
    const xml = await (await get('/sitemap.xml')).text();
    const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)]
      .map(m => m[1])
      .filter(u => u.startsWith(ORIGIN))
      .map(u => u.slice(ORIGIN.length) || '/')
      .filter(p => p !== '/'); // الرئيسية يخدمها server.js نفسه
    expect(paths.length).toBeGreaterThanOrEqual(9);
    for (const p of paths) {
      const res = await get(p);
      expect({ p, status: res.status }).toEqual({ p, status: 200 });
    }
  });

  test('كل صفحة ميزات موجودة في sitemap، وslug مجهول لا يعطي صفحة', async () => {
    const xml = await (await get('/sitemap.xml')).text();
    for (const page of FEATURE_PAGES) expect(xml).toContain(`${ORIGIN}/features/${page.slug}</loc>`);
    expect((await get('/features/does-not-exist')).status).toBe(404);
  });

  test('/commands: كل الأوامر ظاهرة ولكل أمر وصف إنجليزي، وcanonical صحيح', async () => {
    const html = await (await get('/commands')).text();
    const catalog = getCommandCatalog();
    expect((html.match(/class="command-name"/g) || []).length).toBe(catalog.length);
    const undescribed = catalog.filter(c => !PUBLIC_COMMAND_DESCRIPTIONS[c.name]).map(c => c.name);
    expect(undescribed).toEqual([]);
    expect((html.match(/class="command-desc"/g) || []).length).toBe(catalog.length);
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/commands">`);
    const list = html.slice(html.indexOf('id="commandsContainer"'), html.indexOf('id="commandsEmpty"'));
    expect(list.length).toBeGreaterThan(500);
    expect(list).not.toMatch(/[\u0600-\u06FF]/);
    for (const ld of jsonLd(html)) expect(ld['@graph'].length).toBeGreaterThan(0);
  });

  test.each(FEATURE_PAGES.map(p => [p.slug, p]))('/features/%s: canonical وعنوان وأوامر وJSON-LD', async (slug, page) => {
    const html = await (await get(`/features/${slug}`)).text();
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/features/${slug}">`);
    expect(html).toContain(`<title>${page.title.replace(/&/g, '&amp;')}</title>`);
    if (page.groups.length) expect(html).toContain('class="feature-cmd"');
    else expect(html).not.toContain('class="feature-cmd"');
    expect((html.match(/<section class="feature-section">/g) || []).length).toBeGreaterThanOrEqual(page.sections.length);
    expect(jsonLd(html)[0]['@graph'].map(n => n['@type'])).toEqual(['WebPage', 'BreadcrumbList']);
    expect(page.title.length).toBeLessThanOrEqual(65);
    expect(page.metaDescription.length).toBeLessThanOrEqual(160);
  });

  test('/ar: عربية RTL مع hreflang متبادل وكل الأوامر', async () => {
    const html = await (await get('/ar')).text();
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/ar">`);
    expect(html).toContain(`hreflang="en" href="${ORIGIN}/"`);
    expect(html).toContain(`hreflang="ar" href="${ORIGIN}/ar"`);
    expect((html.match(/class="ar-cmd"/g) || []).length).toBe(getCommandCatalog().length);
    jsonLd(html);
  });

  test('الرئيسية: JSON-LD صالح، hreflang، لا Disallow ضد الصفحات العامة، وروابط الدخول nofollow', async () => {
    const html = await ejs.renderFile(
      path.join(ROOT, 'dashboard', 'views', 'public', 'home.ejs'),
      { baseUrl: ORIGIN, inviteUrl: '', supportUrl: '', lang: 'en', dir: 'ltr', title: 'LyrixBot', currentUser: null, csrfToken: 't', t: (k, v) => translate('en', k, v) },
      { views: [path.join(ROOT, 'dashboard', 'views')] }
    );
    const graph = jsonLd(html)[0]['@graph'];
    const types = graph.map(n => n['@type']);
    expect(types).toEqual(['Organization', 'WebSite', 'SoftwareApplication', 'FAQPage']);
    const faq = graph.find(n => n['@type'] === 'FAQPage').mainEntity;
    for (const q of faq) expect(html).toContain(`<summary>${q.name}</summary>`);
    expect(html).toContain(`hreflang="ar" href="${ORIGIN}/ar"`);
    expect(html).toContain('<meta property="og:image:height" content="630">');
    for (const m of html.matchAll(/<a [^>]*href="\/auth\/discord"[^>]*>/g)) expect(m[0]).toContain('rel="nofollow"');
    const inHtml = await ejs.renderFile(
      path.join(ROOT, 'dashboard', 'views', 'public', 'home.ejs'),
      { baseUrl: ORIGIN, inviteUrl: '', supportUrl: '', lang: 'en', dir: 'ltr', title: 'LyrixBot', currentUser: { id: '1' }, csrfToken: 't', t: (k, v) => translate('en', k, v) },
      { views: [path.join(ROOT, 'dashboard', 'views')] }
    );
    expect(inHtml).not.toContain('href="/auth/discord"');
    expect(inHtml).toContain('href="/dashboard"');
    expect(inHtml).toContain('href="/servers"');
    const robots = await (await get('/robots.txt')).text();
    expect(robots).toContain(`Sitemap: ${require('../dashboard/config/env').BASE_URL}/sitemap.xml`);
    expect(robots).not.toMatch(/Disallow:\s*\/\s*$/m);
  });

  test('الصفحات الخاصة بسيرفر ترجع X-Robots-Tag: noindex بينما الصفحات التسويقية لا', async () => {
    const stub = express();
    stub.use((req, res, next) => {
      req.guildId = 'guildA'; req.lang = 'en';
      res.render = () => res.send('ok');
      res.json = obj => res.send(JSON.stringify(obj));
      next();
    });
    stub.use('/', require('../dashboard/routes/public'));
    const t = await listen(stub);
    try {
      for (const p of ['/appeal', '/leaderboard', '/status']) {
        const r = await fetch(t.base + p);
        expect({ p, h: r.headers.get('x-robots-tag') }).toEqual({ p, h: 'noindex' });
      }
      for (const p of ['/commands', '/ar', '/features/moderation']) {
        expect(await (await fetch(t.base + p)).headers.get('x-robots-tag')).toBeNull();
      }
    } finally {
      await new Promise(r => t.server.close(r));
    }
  });

  test('كل ملف أمر في commands/ له وصف إنجليزي ومجموعة عامة (وإلا يظهر بلا وصف في الموقع)', () => {
    const names = [];
    const walk = dir => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.name.endsWith('.js')) {
          const m = fs.readFileSync(full, 'utf8').match(/\.setName\(\s*['"]([a-z0-9_-]+)['"]\s*\)/);
          if (m) names.push(m[1]);
        }
      }
    };
    walk(path.join(ROOT, 'commands'));
    expect(names.length).toBeGreaterThan(30);

    const noDescription = names.filter(n => !PUBLIC_COMMAND_DESCRIPTIONS[n]);
    expect(noDescription).toEqual([]); // أضف الأمر الجديد إلى utils/commandLocales/en.json

    const src = fs.readFileSync(path.join(ROOT, 'dashboard', 'routes', 'public.js'), 'utf8');
    const block = src.match(/const PUBLIC_COMMAND_GROUPS = (\[[\s\S]*?\n\]);/)[1];
    const grouped = new Set([...block.matchAll(/'([a-z0-9-]+)'/g)].map(m => m[1]));
    const ungrouped = names.filter(n => !grouped.has(n));
    expect(ungrouped).toEqual([]); // أضفه إلى PUBLIC_COMMAND_GROUPS في dashboard/routes/public.js
  });

  test('رأس الصفحات العامة يوحّد overflow الـ body مع الرئيسية (حماية التمرير على about/privacy/commands...)', () => {
    const head = fs.readFileSync(path.join(ROOT, 'dashboard', 'views', 'partials', 'public-head.ejs'), 'utf8');
    expect(head).toMatch(/html body\s*\{\s*overflow:\s*visible/);
  });
});
