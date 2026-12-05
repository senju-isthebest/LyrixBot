const crypto = require('crypto');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function ensureToken(req) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(24).toString('hex');
  }
  return req.session.csrfToken;
}

const MARKETING_PATHS = new Set(['/', '/about', '/privacy', '/terms', '/contact', '/commands', '/ar']);

function isMarketingRequest(req) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  return MARKETING_PATHS.has(req.path) || req.path.startsWith('/features/');
}

function isFreshAnonymousSession(session) {
  return !session.csrfToken && Object.keys(session).every(key => key === 'cookie');
}

function csrfTokenMiddleware(req, res, next) {
  if (!req.session) return next();
  if (isMarketingRequest(req) && isFreshAnonymousSession(req.session)) {
    res.locals.csrfToken = '';
    return next();
  }
  res.locals.csrfToken = ensureToken(req);
  next();
}

function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  if (!req.session) return next();

  const provided = req.body?._csrf || req.headers['x-csrf-token'];
  const expected = req.session.csrfToken;

  if (!expected || !provided || typeof provided !== 'string' || !tokensMatch(provided, expected)) {
    return res.status(403).render('errors/403', { title: 'CSRF', lang: res.locals.lang || 'en', dir: res.locals.dir || 'ltr' });
  }
  next();
}

function tokensMatch(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

module.exports = { csrfTokenMiddleware, csrfProtection };
