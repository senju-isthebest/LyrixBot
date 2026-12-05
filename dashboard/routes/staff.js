const express = require('express');
const router = express.Router();

const { requireAuth, requireStaff } = require('../middleware/auth');
const { csrfProtection } = require('../middleware/csrf');
const { setFlash } = require('../middleware/flash');
const db = require('../../utils/database');
const { getTierFromRoleIds } = require('../../utils/promotionChecker');
const env = require('../config/env');
const { getUserAchievementsWithDetails } = require('../../utils/achievements');
const { reconstructPointsSeries, buildSparklineSVG } = require('../services/sparkline');

router.get('/staff', requireAuth, requireStaff, (req, res) => {
  const userId = req.session.user.id;
  const guildId = req.guildId;

  const pointsData = db.getUser(userId, guildId);
  const rank = pointsData.points > 0 ? db.getUserRank(userId, guildId) : null;
  const { tier, nextTier } = getTierFromRoleIds(req.userTier.member.roles || [], guildId);

  let demotionSafety = 100;
  if (tier?.points_required) {
    demotionSafety = Math.min(100, Math.round((pointsData.points / tier.points_required) * 100));
  }

  const history = db.getHistory(userId, guildId, 10);
  const absence = db.getActiveAbsence(userId, guildId);
  const achievements = getUserAchievementsWithDetails(userId, guildId);

  const series = reconstructPointsSeries(pointsData.points, history);
  const sparklineSVG = buildSparklineSVG(series);

  res.render('staff/dashboard', {
    title: res.locals.t('nav.staff'),
    pointsData, rank, tier, nextTier, demotionSafety, history, absence, achievements, sparklineSVG,
  });
});

router.get('/absence', requireAuth, requireStaff, (req, res) => {
  const active = db.getActiveAbsence(req.session.user.id, req.guildId);
  const allActive = db.getAllActiveAbsences(req.guildId);
  res.render('staff/absence', {
    title: res.locals.t('nav.absence'),
    active, allActive,
  });
});

router.post('/absence', requireAuth, requireStaff, express.urlencoded({ extended: true }), csrfProtection, (req, res) => {
  const days = Math.min(90, Math.max(1, parseInt(req.body.duration, 10) || 0));
  const reason = (req.body.reason || 'غير محدد').toString().slice(0, 300);

  if (!days) {
    setFlash(req, 'error', 'أدخل مدة صحيحة بين 1 و90 يوم.');
    return res.redirect('/absence');
  }

  const endAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  db.setAbsence(req.session.user.id, req.guildId, reason, endAt);
  db.addActivityFeedEntry(req.guildId, `عضو من الطاقم سجّل غياباً لمدة ${days} يوم 📋`, '📋');

  setFlash(req, 'success', 'تم إرسال طلب الغياب بنجاح.');
  res.redirect('/absence');
});

const { requireGuildMember, TIER } = require('../middleware/auth');
const { adminActionLimiter } = require('../middleware/rateLimit');
const applyTypes = require('../../utils/applyTypes');

function deciderTypeKeys(req, tierInfo = req.userTier) {
  const roles = new Set((tierInfo?.member?.roles || []).map(String));
  const rows = db.getGuildApplyTypeRows(req.guildId);
  if (tierInfo?.tier === TIER.ADMIN) return rows.map(r => r.type_key);
  return rows.filter(r => (r.approver_role_ids || []).some(id => roles.has(String(id)))).map(r => r.type_key);
}

router.get('/staff/applications', requireAuth, requireGuildMember, (req, res) => {
  const keys = deciderTypeKeys(req);
  if (keys.length === 0) return res.status(403).render('errors/403', { title: '403' });
  const Types = applyTypes.typesMapForAdmin(req.guildId);
  const pendingByType = {};
  for (const key of keys) {
    pendingByType[key] = db.getPendingApplicationsByType(req.guildId, key).map(a => ({ ...a, answers: JSON.parse(a.answers) }));
  }
  res.render('staff/applications', { title: res.locals.t('staff.applications.title'), keys, Types, pendingByType });
});

router.post('/staff/applications/:id/decide', requireAuth, requireGuildMember, adminActionLimiter, express.urlencoded({ extended: true }), csrfProtection, async (req, res) => {
  const applicationId = parseInt(req.params.id, 10);
  if (!['accept', 'reject'].includes(req.body.decision) || !Number.isInteger(applicationId)) {
    setFlash(req, 'error', res.locals.t('staff.applications.invalid'));
    return res.redirect('/staff/applications');
  }
  const application = db.getApplicationById(applicationId, req.guildId); // مقيّد بالسيرفر النشط
  if (!application) {
    setFlash(req, 'error', res.locals.t('staff.applications.notFound'));
    return res.redirect('/staff/applications');
  }
  let fresh;
  try { fresh = await require('../services/rbac').resolveUserTier(req.session.user.id, req.guildId); } catch { fresh = null; }
  if (!fresh || !deciderTypeKeys(req, fresh).includes(application.type)) {
    return res.status(403).render('errors/403', { title: '403' });
  }
  const reason = (req.body.reason || '').toString().slice(0, 300) || null;
  const result = await require('../services/applicationDecision').decideApplication({
    db, discordApi: require('../services/discordApi'), guildId: req.guildId, applicationId, decision: req.body.decision, reason, actorId: req.session.user.id,
  });
  if (!result.ok) setFlash(req, 'warning', res.locals.t('staff.applications.already'));
  else setFlash(req, 'success', res.locals.t(result.accepted ? 'staff.applications.accepted' : 'staff.applications.rejected'));
  res.redirect('/staff/applications');
});

module.exports = router;
