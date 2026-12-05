'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  router.get('/admin/polls', (req, res) => {
    const polls = db.getRecentPolls(req.guildId, 30).map(p => ({
      ...p, results: db.getPollResults(p.id, p.options.length),
    }));
    res.render('admin/polls', { title: res.locals.t('nav.polls'), polls });
  });

  router.get('/admin/birthdays', (req, res) => {
    const birthdays = db.getUpcomingBirthdays(req.guildId, 50);
    res.render('admin/birthdays', { title: res.locals.t('nav.birthdays'), birthdays });
  });

  router.get('/admin/temproles', (req, res) => {
    const tempRoles = db.getActiveTempRoles(req.guildId);
    res.render('admin/temproles', { title: res.locals.t('nav.temproles'), tempRoles });
  });

  router.get('/admin/levelroles', (req, res) => {
    const levelRoles = db.getLevelRoles(req.guildId);
    res.render('admin/levelroles', { title: res.locals.t('nav.levelroles'), levelRoles });
  });

  router.post('/admin/levelroles/add', (req, res) => {
    const points = parseInt(req.body.points, 10);
    const roleId = (req.body.role_id || '').trim();

    if (!roleId || isNaN(points) || points < 1) {
      setFlash(req, 'error', 'أدخل نقاط صحيحة ومعرف رتبة صحيح.');
      return res.redirect('/admin/levelroles');
    }

    db.addLevelRole(req.guildId, points, roleId);
    setFlash(req, 'success', 'تم إضافة رتبة المكافأة.');
    res.redirect('/admin/levelroles');
  });

  router.post('/admin/levelroles/:roleId/remove', (req, res) => {
    const removed = db.removeLevelRole(req.guildId, req.params.roleId);
    setFlash(req, removed ? 'success' : 'error', removed ? 'تم الحذف.' : 'ما لقيت هذي الرتبة.');
    res.redirect('/admin/levelroles');
  });

  router.get('/admin/welcome', (req, res) => {
    const settings = resolveWelcomeLeaveSettings(req.guildId);
    res.render('admin/welcome', { title: res.locals.t('nav.welcome'), settings });
  });

  router.post('/admin/welcome', (req, res) => {
    db.setGuildSettings(req.guildId, {
      welcome_enabled: req.body.welcome_enabled === 'on',
      welcome_channel_id: (req.body.welcome_channel_id || '').trim(),
      welcome_message: (req.body.welcome_message || '').trim().slice(0, 500),
      welcome_dm_enabled: req.body.welcome_dm_enabled === 'on',
      leave_enabled: req.body.leave_enabled === 'on',
      leave_channel_id: (req.body.leave_channel_id || '').trim(),
      leave_message: (req.body.leave_message || '').trim().slice(0, 500),
    });
    setFlash(req, 'success', 'تم حفظ إعدادات الترحيب والمغادرة.');
    res.redirect('/admin/welcome');
  });

};
