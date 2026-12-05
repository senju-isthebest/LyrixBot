'use strict';

const express = require('express');

async function startTestApp(routeModule, ctx, { session = { user: { id: 'admin1', username: 'tester' } }, guildId = 'guildA', views = false, lang = 'en' } = {}) {
  const app = express();
  let dictionary = null;
  if (views) {
    const path = require('path');
    app.set('view engine', 'ejs');
    app.set('views', path.join(__dirname, '../../dashboard/views'));
    dictionary = require('../../dashboard/locales/' + lang + '.json');
  }
  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());

  app.use((req, res, next) => {
    req.session = session;
    req.guildId = guildId;
    res.locals = res.locals || {};
    const fmt = (text, v) => (v ? String(text).replace(/\{(\w+)\}/g, (m, x) => (v[x] === undefined || v[x] === null ? m : String(v[x]))) : text);
    res.locals.t = dictionary ? (k, v) => fmt(dictionary[k] ?? k, v) : (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k);
    res.locals.csrfToken = 'test-csrf-token';
    if (views) {
      Object.assign(res.locals, {
        lang, dir: lang === 'ar' ? 'rtl' : 'ltr', supportedLangs: ['ar', 'en', 'fr'],
        currentUser: session.user || null, isOwner: false, activeGuildId: guildId,
        dashboardNotice: null, inboxUnreadCount: 0, userTier: { tier: 'admin' }, flash: null,
      });
    }
    next();
  });

  const router = express.Router();
  routeModule(router, ctx);
  app.use('/', router);

  app.use((err, req, res, next) => {
    res.status(500).json({ error: err.message, stack: err.stack });
  });

  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const { port } = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

module.exports = { startTestApp };
