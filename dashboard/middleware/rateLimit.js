const rateLimit = require('express-rate-limit');

const authLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 دقائق
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'محاولات كثيرة جداً لتسجيل الدخول. حاول بعد قليل.' },
});

const adminActionLimiter = rateLimit({
  windowMs: 60 * 1000, // دقيقة واحدة
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'طلبات كثيرة جداً. انتظر قليلاً ثم حاول مرة أخرى.' },
});

const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
});

const apiKeyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded. Max 100 requests/minute.' },
});

function createAppealLimiter(handler) {
  return rateLimit({
    windowMs: 60 * 60 * 1000, // ساعة
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    handler,
  });
}

module.exports = { authLimiter, adminActionLimiter, globalLimiter, apiKeyLimiter, createAppealLimiter };
