const { resolveUserTier, TIER } = require('../services/rbac');

const TIER_CACHE_TTL_MS = 30_000;

function requireAuth(req, res, next) {
  if (!req.session?.user) {
    return res.redirect('/auth/discord');
  }
  next();
}

async function attachTier(req, res, next) {
  if (!req.session?.user) return next();

  const guildId = req.guildId; // يُفترض resolveGuildContext ركّب قبل هذا الميدل وير
  const cached = req.session.tierCache;
  const now = Date.now();
  if (cached && cached.guildId === guildId && now - cached.at < TIER_CACHE_TTL_MS) {
    req.userTier = cached.data;
    return next();
  }

  let data;
  try {
    data = await resolveUserTier(req.session.user.id, guildId);
  } catch (err) {
    require('../services/errorTracking').logError('AttachTier', err, { guildId });
    req.userTier = { tier: TIER.GUEST, member: null, isAdmin: false, isStaff: false };
    return next();
  }
  req.session.tierCache = { at: now, guildId, data };
  req.userTier = data;
  next();
}

function requireGuildMember(req, res, next) {
  if (!req.userTier || req.userTier.tier === TIER.GUEST) {
    return res.status(403).render('errors/403', { title: '403' });
  }
  next();
}

function requireStaff(req, res, next) {
  if (!req.userTier || (req.userTier.tier !== TIER.STAFF && req.userTier.tier !== TIER.ADMIN)) {
    return res.status(403).render('errors/403', { title: '403' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.userTier || req.userTier.tier !== TIER.ADMIN) {
    return res.status(403).render('errors/403', { title: '403' });
  }
  next();
}

const { isSuperAdmin } = require('./superAdmin');

function requireSuperAdmin(req, res, next) {
  if (!isSuperAdmin(req)) {
    return res.status(403).render('errors/403', { title: '403', message: 'هذي الصفحة مخصّصة للمشرف الأعلى فقط.' });
  }
  next();
}

module.exports = { requireAuth, requireGuildMember, attachTier, requireStaff, requireAdmin, requireSuperAdmin, isSuperAdmin, TIER };
