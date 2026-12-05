const express = require('express');
const session = require('express-session');
const path = require('path');
const helmet = require('helmet');

const env = require('./config/env');
const { i18nMiddleware } = require('./middleware/i18n');
const { siteInfoMiddleware } = require('./middleware/siteInfo');
const { attachTier } = require('./middleware/auth');
const { dashboardHomeFor } = require('./services/dashboardHome');
const { resolveGuildContext } = require('./middleware/guildContext');
const { csrfTokenMiddleware } = require('./middleware/csrf');
const { flashMiddleware } = require('./middleware/flash');
const { authLimiter, globalLimiter } = require('./middleware/rateLimit');
const SqliteSessionStore = require('./services/sqliteSessionStore');
const { broadcast } = require('./services/sse');
const { logError } = require('./services/errorTracking');

const authRoutes = require('./routes/auth');
const memberRoutes = require('./routes/member');
const staffRoutes = require('./routes/staff');
const adminRoutes = require('./routes/admin');
const apiRoutes = require('./routes/api');
const notificationRoutes = require('./routes/notifications');
const appearanceRoutes = require('./routes/appearance');
const publicRoutes = require('./routes/public');
const publicApiRoutes = require('./routes/public-api');
const ownerRoutes = require('./routes/owner');
const webhookRoutes = require('./routes/webhooks');
const { apiKeyLimiter } = require('./middleware/rateLimit');

const db = require('../utils/database');
const { OWNER_IDS } = require('../utils/config');

const app = express();

// إعدادات النشر خلف Cloudflare Tunnel / Reverse Proxy
app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// السماح بمرور ملفات التحقق لشهادة SSL
app.use('/.well-known', express.static(path.join(__dirname, 'public/.well-known')));

app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, filePath) {
    if (/\.(?:png|jpe?g|webp|svg|ico|woff2?|ttf)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=604800');
    }
  }
}));

// ترويسات الأمان
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));

// منع فهرسة صفحات تسجيل الدخول والداشبورد الخاصة
app.use((req, res, next) => {
  const privatePaths = [
    '/servers',
    '/admin',
    '/staff',
    '/profile',
    '/settings',
    '/auth'
  ];

  const isPrivate = privatePaths.some(route =>
    req.path === route || req.path.startsWith(route + '/')
  );

  if (isPrivate) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }

  next();
});

// فحص صحة التشغيل
app.get('/healthz', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: Date.now()
  });
});

// شبكة أمان عامة ضد الإغراق الآلي
app.use(globalLimiter);

app.use(session({
  name: 'lyrix.sid',
  store: new SqliteSessionStore({
    ttlMs: 1000 * 60 * 60 * 24 * 7,
    secret: env.SESSION_SECRET
  }),
  secret: env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: env.IS_PROD,
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 24 * 7,
  },
}));

app.use(i18nMiddleware);
app.use(siteInfoMiddleware);
app.use(csrfTokenMiddleware);
app.use(flashMiddleware);

app.use('/auth', authLimiter);

app.use((req, res, next) => {
  res.locals.currentUser = req.session?.user || null;
  res.locals.isOwner = !!req.session?.user &&
    OWNER_IDS.includes(req.session.user.id);
  next();
});

// تحديد الصفحات العامة التي لا تحتاج إلى اختيار سيرفر
const publicPaths = [
  '/',
  '/about',
  '/privacy',
  '/terms',
  '/contact',
  '/appeal',
  '/leaderboard',
  '/status',
  '/status/data.json',
  '/commands',
  '/ar'
];

// منع تحويل الصفحات العامة إلى /servers
app.use((req, res, next) => {
  const isPublicRoute = publicPaths.includes(req.path) || req.path.startsWith('/features/');

  const isServerSelection =
    req.path === '/servers' ||
    req.path === '/servers/select' ||
    req.path === '/api/appearance';

  const isAuthRoute = req.path.startsWith('/auth/');

  if (
    req.session?.user &&
    !req.session.activeGuildId &&
    !isServerSelection &&
    !isAuthRoute &&
    !isPublicRoute
  ) {
    return res.redirect('/servers');
  }

  next();
});

app.use(resolveGuildContext);

app.use((req, res, next) => {
  res.locals.activeGuildId = req.guildId;
  next();
});

app.use((req, res, next) => {
  if (req.guildId) {
    try {
      const notice = db.getDashboardNotice(req.guildId);
      res.locals.dashboardNotice = notice.enabled ? notice : null;
      res.locals.inboxUnreadCount = db.getInboxUnreadCount(req.guildId);
    } catch {
      res.locals.dashboardNotice = null;
      res.locals.inboxUnreadCount = 0;
    }
  } else {
    res.locals.dashboardNotice = null;
    res.locals.inboxUnreadCount = 0;
  }

  next();
});

app.use(attachTier);

app.use((req, res, next) => {
  res.locals.userTier = req.userTier || null;
  next();
});

app.get('/dashboard', (req, res) => res.redirect(dashboardHomeFor(req)));

app.get('/', (req, res) => {
  return res.render('public/home', {
    title: res.locals.t('brand')
  });
});

// Routes
app.use('/auth', authRoutes);
app.use('/', webhookRoutes);
app.use('/', publicRoutes);
app.use('/', ownerRoutes);
app.use('/', memberRoutes);
app.use('/', staffRoutes);
app.use('/', adminRoutes);
app.use('/', notificationRoutes);
app.use('/api', appearanceRoutes);
app.use('/api', apiRoutes);
app.use('/api/v1', apiKeyLimiter, publicApiRoutes);

// صفحة 404
app.use((req, res) => {
  res.status(404).render('errors/404', {
    title: '404'
  });
});

// معالجة الأخطاء
app.use((err, req, res, next) => {
  const errorId = logError('DashboardRoute', err, {
    method: req.method,
    path: req.path,
    guildId: req.guildId,
    userId: req.session?.user?.id,
  });

  if (res.headersSent) return next(err);

  res.status(500).render('errors/500', {
    title: '500',
    message: env.IS_PROD ? null : err.message,
    errorId
  });
});

process.on('uncaughtException', err =>
  logError('UncaughtException', err)
);

process.on('unhandledRejection', err =>
  logError(
    'UnhandledRejection',
    err instanceof Error ? err : new Error(String(err))
  )
);

app.listen(env.PORT, '0.0.0.0', () => {
  console.log(`🌐 Lyrix Dashboard شغّالة على المنفذ ${env.PORT}`);
  console.log(`   محلياً: http://localhost:${env.PORT}`);
  console.log(`   BASE_URL: ${env.BASE_URL}`);
  console.log(`   OAuth2 Redirect URI: ${env.OAUTH_REDIRECT_URI}`);

  if (!env.DISCORD_CLIENT_SECRET) {
    console.warn('⚠️  DISCORD_CLIENT_SECRET غير مضبوط في .env');
  }
});

setInterval(() => {
  try {
    const { drainDashboardNotifications } = require('../utils/database');
    const events = drainDashboardNotifications();

    for (const n of events) {
      broadcast(
        'notification',
        {
          title: n.title,
          body: n.body,
          level: n.level
        },
        n.guild_id
      );
    }
  } catch (err) {
    console.error('[NotificationQueue Poller]', err.message);
  }
}, 2000);
