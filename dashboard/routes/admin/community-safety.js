'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  router.get('/admin/confessions', (req, res) => {
    const settings = db.getConfessionSettings(req.guildId);
    const confessions = db.getRecentConfessions(req.guildId, 30);
    res.render('admin/confessions', { title: res.locals.t('page.confessions'), settings, confessions });
  });

  router.post('/admin/confessions/settings', (req, res) => {
    db.setConfessionSettings(req.guildId, {
      enabled: req.body.enabled === 'on',
      channelId: (req.body.channel_id || '').trim() || null,
      modLogChannelId: (req.body.mod_log_channel_id || '').trim() || null,
      cooldownSeconds: parseInt(req.body.cooldown_seconds, 10) || 300,
    });
    setFlash(req, 'success', res.locals.t('flash.community.confessionsSaved'));
    res.redirect('/admin/confessions');
  });

  router.get('/admin/announcements', (req, res) => {
    const announcements = db.getGuildAnnouncements(req.guildId);
    res.render('admin/announcements', { title: res.locals.t('page.announcements'), announcements });
  });

  router.post('/admin/announcements/add', (req, res) => {
    const channelId = (req.body.channel_id || '').trim();
    const description = (req.body.description || '').trim();
    const sendAtLocal = req.body.send_at; // من input[type=datetime-local]

    if (!channelId || !description || !sendAtLocal) {
      setFlash(req, 'error', res.locals.t('flash.community.fieldsRequired'));
      return res.redirect('/admin/announcements');
    }

    db.addScheduledAnnouncement(req.guildId, {
      channelId,
      title: (req.body.title || '').trim() || null,
      description,
      color: (req.body.color || '5865F2').replace('#', '').trim(),
      sendAt: new Date(sendAtLocal).toISOString(),
      repeatRule: ['daily', 'weekly', 'monthly'].includes(req.body.repeat_rule) ? req.body.repeat_rule : null,
      createdBy: req.session.user?.id,
    });
    setFlash(req, 'success', res.locals.t('flash.community.scheduled'));
    res.redirect('/admin/announcements');
  });

  router.post('/admin/announcements/:id/remove', (req, res) => {
    const removed = db.deleteScheduledAnnouncement(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, removed ? 'success' : 'error', res.locals.t(removed ? 'flash.community.announcementDeleted' : 'flash.community.announcementNotFound'));
    res.redirect('/admin/announcements');
  });

  router.get('/admin/slowmode-automation', (req, res) => {
    const settings = db.getSlowmodeAutomation(req.guildId);
    res.render('admin/slowmode-automation', { title: res.locals.t('page.slowmode'), settings });
  });

  router.post('/admin/slowmode-automation/settings', (req, res) => {
    db.setSlowmodeAutomation(req.guildId, {
      enabled: req.body.enabled === 'on',
      msgThreshold: parseInt(req.body.msg_threshold, 10) || 8,
      windowSeconds: parseInt(req.body.window_seconds, 10) || 10,
      slowmodeSeconds: parseInt(req.body.slowmode_seconds, 10) || 10,
      revertAfterSeconds: parseInt(req.body.revert_after_seconds, 10) || 300,
    });
    setFlash(req, 'success', res.locals.t('flash.community.slowmodeSaved'));
    res.redirect('/admin/slowmode-automation');
  });

};
