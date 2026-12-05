const express = require('express');
const router = express.Router();

const { requireAuth, requireGuildMember } = require('../middleware/auth');
const { csrfProtection } = require('../middleware/csrf');
const { setFlash } = require('../middleware/flash');
const { getGuild, listManageableSharedGuilds, listManageableGuilds, getBotInviteUrl } = require('../services/discordApi');
const db = require('../../utils/database');
const { computeSetupCompletion } = require('../../utils/setupCompletion');
const applyTypes = require('../../utils/applyTypes');
const applyService = require('../services/applyService');
const env = require('../config/env');
const { getUserAchievementsWithDetails } = require('../../utils/achievements');
const { logError } = require('../services/errorTracking');

router.get('/servers', requireAuth, async (req, res) => {
  try {
    const manageableGuilds = await listManageableGuilds(req.session.user.accessToken);
    const guilds = manageableGuilds.filter(g => g.installed).map(g => {
      const branded = !!db.getGuildBotProfile(g.id);
      const setup = computeSetupCompletion(g.id, branded);
      const setupMissing = setup.missing.map(k => res.locals.t(`common.setupMissing.${k}`));
      return { ...g, setupPercent: setup.percent, setupMissing };
    });
    const inviteGuilds = manageableGuilds.filter(g => !g.installed).map(g => ({ ...g, inviteUrl: getBotInviteUrl(g.id) }));
    if (guilds.length === 1 && inviteGuilds.length === 0) {
      req.session.activeGuildId = guilds[0].id;
      req.session.tierCache = null;
      return res.redirect('/dashboard');
    }
    res.render('member/servers', { title: 'Choose a server', guilds, inviteGuilds, loadError: false });
  } catch (err) {
    logError('ServerPicker', err, { userId: req.session.user?.id });
    res.render('member/servers', { title: 'Choose a server', guilds: [], inviteGuilds: [], loadError: true });
  }
});

router.post('/servers/select', requireAuth, express.urlencoded({ extended: false }), csrfProtection, async (req, res) => {
  const targetGuildId = (req.body.guildId || '').trim();
  try {
    const guilds = await listManageableSharedGuilds(req.session.user.accessToken);
    if (!guilds.some(g => g.id === targetGuildId)) throw new Error('Guild is not manageable');
    req.session.activeGuildId = targetGuildId;
    req.session.tierCache = null;
    res.redirect('/dashboard');
  } catch (err) {
    logError('ServerPickerSelect', err, { userId: req.session.user?.id });
    setFlash(req, 'error', 'Please choose a server where you can manage Lyrix.');
    res.redirect('/servers');
  }
});

router.get('/profile', requireAuth, async (req, res) => {
  const member = req.userTier.member;
  const achievements = getUserAchievementsWithDetails(req.session.user.id, req.guildId);

  if (!member) {
    return res.render('member/profile', { title: res.locals.t('nav.profile'), member: null, pointsData: null, rank: null, achievements });
  }

  const pointsData = db.getUser(req.session.user.id, req.guildId);
  const rank = pointsData.points > 0 ? db.getUserRank(req.session.user.id, req.guildId) : null;

  let guild = null;
  try { guild = await getGuild(req.guildId); } catch { /* graceful degrade */ }

  const topRoleNames = (member.roles || []).length && guild?.roles
    ? guild.roles?.filter?.(r => member.roles.includes(r.id)).map(r => r.name)
    : [];

  res.render('member/profile', {
    title: res.locals.t('nav.profile'),
    member,
    pointsData,
    rank,
    joinedAt: member.joined_at,
    topRoleNames: Array.isArray(topRoleNames) ? topRoleNames.slice(0, 5) : [],
    achievements,
  });
});

router.get('/profile/my-data.json', requireAuth, (req, res) => {
  const userId = req.session.user.id;
  const guildId = req.guildId;

  const data = {
    exportedAt: new Date().toISOString(),
    userId,
    points: db.getUser(userId, guildId),
    pointsHistory: db.getHistory ? db.getHistory(userId, guildId, 500) : [],
    warnings: db.getWarnings(guildId, userId, { activeOnly: false }),
    modCases: db.getUserModCases(guildId, userId, 500),
    tickets: db.db.prepare('SELECT * FROM tickets WHERE guild_id = ? AND user_id = ?').all(guildId, userId),
    suggestions: db.db.prepare('SELECT * FROM suggestions WHERE guild_id = ? AND user_id = ?').all(guildId, userId),
    achievements: db.getUserAchievements ? db.getUserAchievements(userId, guildId) : [],
  };

  res.setHeader('Content-Disposition', `attachment; filename="my-data-${userId}.json"`);
  res.setHeader('Content-Type', 'application/json');
  res.send(JSON.stringify(data, null, 2));
});

router.post('/profile/delete-my-data', requireAuth, requireGuildMember, csrfProtection, (req, res) => {
  const userId = req.session.user.id;
  const guildId = req.guildId;

  db.createDataDeletionRequest(guildId, userId);
  setFlash(req, 'success', res.locals.t('flash.member.deleteRequested'));
  res.redirect('/profile');
});

const APPLY_ERROR_CODES = new Set(['unknown_type', 'missing_fields', 'server_error', 'pending', 'cooldown', 'blacklisted']);
const applyError = (res, code) => (APPLY_ERROR_CODES.has(code) ? res.locals.t(`flash.member.apply.${code}`) : code);

router.get('/apply', requireAuth, (req, res) => {
  const settings = db.getApplySettings(req.guildId);
  const isBlacklisted = db.isBlacklisted(req.session.user.id, req.guildId);

  const types = Object.entries(applyTypes.getApplicableTypes(req.guildId)).map(([key, t]) => ({
    key, label: t.label,
    questions: applyService.getEffectiveQuestions(key, req.guildId),
  }));

  res.render('member/apply', {
    title: res.locals.t('nav.apply'),
    isOpen: !!settings.is_open,
    isBlacklisted,
    types,
  });
});

router.post('/apply/:type', requireAuth, requireGuildMember, express.urlencoded({ extended: true }), csrfProtection, async (req, res) => {
  const typeKey = req.params.type;
  if (!applyTypes.getApplicableTypes(req.guildId)[typeKey]) {
    setFlash(req, 'error', applyError(res, 'unknown_type'));
    return res.redirect('/apply');
  }

  const blocker = applyService.checkSubmissionBlockers(req.session.user.id, req.guildId, typeKey);
  if (blocker) {
    setFlash(req, 'error', applyError(res, blocker));
    return res.redirect('/apply');
  }

  const questions = applyService.getEffectiveQuestions(typeKey, req.guildId);
  const answers = {};
  for (const q of questions) {
    const val = (req.body[q.id] || '').toString().trim().slice(0, 500);
    if (!val) {
      setFlash(req, 'error', applyError(res, 'missing_fields'));
      return res.redirect('/apply');
    }
    answers[q.id] = val;
  }

  try {
    await applyService.submitWebApplication(req.guildId, req.session.user, typeKey, answers);
    setFlash(req, 'success', res.locals.t('flash.member.applySent'));
    res.redirect('/apply');
  } catch (err) {
    const errorId = logError('WebApplySubmit', err, { guildId: req.guildId, typeKey });
    setFlash(req, 'error', `${applyError(res, 'server_error')} [${res.locals.t('errors.500.errorId')}: ${errorId}]`);
    res.redirect('/apply');
  }
});

router.get('/api/my-guilds', requireAuth, async (req, res) => {
  try {
    const guilds = await listManageableSharedGuilds(req.session.user.accessToken);
    res.json({ guilds, activeGuildId: req.guildId });
  } catch (err) {
    logError('MyGuilds', err, { userId: req.session.user?.id });
    res.json({ guilds: [], activeGuildId: req.guildId });
  }
});

router.post('/switch-guild', requireAuth, express.urlencoded({ extended: false }), express.json(), csrfProtection, async (req, res) => {
  const targetGuildId = (req.body.guildId || '').trim();
  try {
    const allowed = await listManageableSharedGuilds(req.session.user.accessToken);
    if (!allowed.some(g => g.id === targetGuildId)) {
      setFlash(req, 'error', res.locals.t('flash.member.cannotSwitch'));
      return res.redirect('back');
    }
    req.session.activeGuildId = targetGuildId;
    req.session.tierCache = null; // إجبار إعادة حساب فئة المستخدم على السيرفر الجديد فوراً
    setFlash(req, 'success', res.locals.t('flash.member.switched'));
    res.redirect('/dashboard');
  } catch (err) {
    const errorId = logError('SwitchGuild', err, { userId: req.session?.user?.id });
    setFlash(req, 'error', `${res.locals.t('flash.member.switchFailed')} [${res.locals.t('errors.500.errorId')}: ${errorId}]`);
    res.redirect('back');
  }
});

module.exports = router;
