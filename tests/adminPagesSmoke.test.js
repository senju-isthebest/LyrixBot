const express = require('express');
const path = require('path');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const GUILD = '111111111111111111';

const SKIP = /(export|\.csv|\.json|\/stream|\/preview)/;

function listGetPaths(router) {
  const out = [];
  for (const layer of router.stack) {
    if (layer.route && layer.route.methods.get && typeof layer.route.path === 'string' && !layer.route.path.includes(':') && layer.route.path.startsWith('/admin')) {
      out.push(layer.route.path);
    }
  }
  return [...new Set(out)].filter(p => !SKIP.test(p)).sort();
}

describe('لوحة الأدمن — كل صفحات GET تُرندر بلا 5xx', () => {
  let tmpPath, server, baseUrl, paths;

  beforeAll(async () => {
    ({ tmpPath } = freshTestDb());
    const adminRouter = require('../dashboard/routes/admin');
    paths = listGetPaths(adminRouter);

    const app = express();
    app.set('view engine', 'ejs');
    app.set('views', path.join(__dirname, '../dashboard/views'));
    const dict = require('../dashboard/locales/en.json');
    app.use(express.urlencoded({ extended: true }));
    app.use((req, res, next) => {
      req.session = {
        user: { id: 'admin1', username: 'tester' }, activeGuildId: GUILD,
        tierCache: { at: Date.now() + 1e10, guildId: GUILD, data: { tier: 'admin', member: { id: 'admin1', roles: [] }, isAdmin: true, isStaff: true } },
      };
      req.guildId = GUILD;
      Object.assign(res.locals, {
        t: (k) => dict[k] ?? k, lang: 'en', dir: 'ltr', supportedLangs: ['ar', 'en', 'fr'], csrfToken: 'x',
        currentUser: req.session.user, isOwner: false, activeGuildId: GUILD, dashboardNotice: null, inboxUnreadCount: 0,
        userTier: { tier: 'admin' }, flash: null,
      });
      next();
    });
    app.use(adminRouter);
    app.use((err, req, res, next) => res.status(500).json({ error: err.message }));
    await new Promise(r => { server = app.listen(0, r); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(async () => { await new Promise(r => server.close(r)); cleanupTestDb(tmpPath); });

  test('اكتشاف الراوتات يعمل ويجد عشرات الصفحات (حماية من فحص فارغ)', () => {
    expect(paths.length).toBeGreaterThan(40);
    expect(paths).toContain('/admin/commands');
    expect(paths).toContain('/admin/tickets');
  });

  test('كل صفحة ترجع أقل من 500', async () => {
    const failures = [];
    for (const p of paths) {
      const res = await fetch(baseUrl + p, { redirect: 'manual', headers: { Accept: 'text/html' } });
      if (res.status >= 500) failures.push(`${p} → ${res.status}`);
    }
    expect(failures).toEqual([]);
  }, 120000);
});
