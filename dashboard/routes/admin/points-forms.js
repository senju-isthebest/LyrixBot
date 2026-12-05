'use strict';

const { toCsv } = require('../../../utils/csv');
const { botT } = require('../../../utils/botI18n');

module.exports = function registerAdminRoutes(router, ctx) {
  const applyTypes = require('../../../utils/applyTypes');
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  router.get('/admin/points', (req, res) => {
    const page = Math.max(0, parseInt(req.query.page, 10) || 0);
    const search = (req.query.q || '').trim().slice(0, 50);
    const limit = 25;

    const total = db.getUsersCount(req.guildId, search);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const staff = db.getUsersPaginated(req.guildId, { limit, offset: page * limit, search });

    res.render('admin/points', {
      title: res.locals.t('admin.points.title'),
      staff, page, totalPages, total, search,
    });
  });

  router.get('/admin/points/export.csv', (req, res) => {
    const rows = db.getAllUsers(req.guildId);
    const csv = toCsv(
      ['user_id', 'points', 'message_count', 'voice_minutes'],
      rows.map(r => [r.user_id, r.points, r.message_count, r.voice_minutes])
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="points-${req.guildId}-${Date.now()}.csv"`);
    res.send(`${csv}\n`);
  });

  router.post('/admin/points/:userId/adjust', (req, res) => {
    const { parsePointsAmount, isValidUserId, MAX_ADJUSTMENT } = require('../../../utils/pointsInput');
    const amount = parsePointsAmount(req.body.amount);
    if (amount === null || !isValidUserId(req.params.userId)) {
      setFlash(req, 'error', res.locals.t('flash.points.invalidAmount', { max: MAX_ADJUSTMENT }));
      return res.redirect('/admin/points');
    }
    db.addPoints(req.params.userId, req.guildId, amount, req.body.reason || botT(req.guildId, 'pts.dashboardAdjust'), req.session.user.id);
    setFlash(req, 'success', res.locals.t('flash.points.adjusted', { amount: `${amount > 0 ? '+' : ''}${amount}` }));
    res.redirect('/admin/points');
  });

  router.post('/admin/points/:userId/reset', (req, res) => {
    db.resetUser(req.params.userId, req.guildId, req.session.user.id);
    setFlash(req, 'success', res.locals.t('flash.points.reset'));
    res.redirect('/admin/points');
  });

  router.get('/admin/form-builder', (req, res) => {
    const questionsByType = {};
    const Types = applyTypes.typesMapForAdmin(req.guildId);
    for (const key of Object.keys(Types)) {
      const dynamic = db.getAllApplyQuestionsRaw(key, req.guildId);
      questionsByType[key] = dynamic.length > 0
        ? dynamic
        : (Types[key].questions || []).map((q, i) => ({ question_key: q.id, label: q.label, position: i }));
    }
    res.render('admin/form-builder', { title: res.locals.t('admin.formBuilder.title'), Types, questionsByType });
  });

  router.post('/admin/form-builder/:type', (req, res) => {
    const typeKey = req.params.type;
    const typeDef = applyTypes.resolveType(req.guildId, typeKey);
    if (!typeDef) return res.redirect('/admin/form-builder');

    const keys = [].concat(req.body.question_key || []);
    const labels = [].concat(req.body.label || []);
    const questions = keys.map((key, i) => ({ question_key: key, label: labels[i] })).filter(q => q.question_key && q.label);

    if (questions.length === 0 || questions.length > 5) {
      setFlash(req, 'error', res.locals.t('flash.points.questionsRange'));
      return res.redirect('/admin/form-builder');
    }

    db.replaceApplyQuestions(typeKey, req.guildId, questions);
    setFlash(req, 'success', res.locals.t('flash.points.questionsSaved', { type: typeDef.label }));
    res.redirect('/admin/form-builder');
  });

};
