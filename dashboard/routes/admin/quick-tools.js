'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;
  const { FEATURE_FLAGS_MANIFEST } = require('../../../utils/featureFlagsManifest');

  router.get('/admin/canned-responses', (req, res) => {
    const tags = db.getGuildCannedResponses(req.guildId);
    res.render('admin/canned-responses', { title: res.locals.t('page.cannedResponses'), tags });
  });

  router.post('/admin/canned-responses/add', (req, res) => {
    const tag = (req.body.tag || '').trim();
    const content = (req.body.content || '').trim();
    if (!tag || !content) {
      setFlash(req, 'error', res.locals.t('flash.quick.nameContentRequired'));
      return res.redirect('/admin/canned-responses');
    }
    db.addCannedResponse(req.guildId, tag, content, req.session.user?.id);
    setFlash(req, 'success', res.locals.t('flash.common.saved'));
    res.redirect('/admin/canned-responses');
  });

  router.post('/admin/canned-responses/:id/remove', (req, res) => {
    const removed = db.removeCannedResponse(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, removed ? 'success' : 'error', res.locals.t(removed ? 'flash.common.deleted' : 'flash.common.replyNotFound'));
    res.redirect('/admin/canned-responses');
  });

  router.get('/admin/sticky-messages', (req, res) => {
    const stickies = db.getGuildStickyMessages(req.guildId);
    res.render('admin/sticky-messages', { title: res.locals.t('page.stickyMessages'), stickies });
  });

  router.post('/admin/sticky-messages/add', (req, res) => {
    const channelId = (req.body.channel_id || '').trim();
    const content = (req.body.content || '').trim();
    if (!channelId || !content) {
      setFlash(req, 'error', res.locals.t('flash.quick.channelContentRequired'));
      return res.redirect('/admin/sticky-messages');
    }
    db.setStickyMessage(req.guildId, channelId, content);
    setFlash(req, 'success', res.locals.t('flash.common.saved'));
    res.redirect('/admin/sticky-messages');
  });

  router.post('/admin/sticky-messages/:id/remove', (req, res) => {
    const removed = db.removeStickyMessage(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, removed ? 'success' : 'error', res.locals.t(removed ? 'flash.common.deleted' : 'flash.common.messageNotFound'));
    res.redirect('/admin/sticky-messages');
  });

  router.get('/admin/status-rotation', (req, res) => {
    const rotation = db.getStatusRotation(req.guildId);
    res.render('admin/status-rotation', { title: res.locals.t('page.statusRotation'), rotation });
  });

  router.post('/admin/status-rotation/add', (req, res) => {
    const type = ['playing', 'watching', 'listening', 'competing'].includes(req.body.type) ? req.body.type : 'watching';
    const text = (req.body.text || '').trim();
    if (!text) {
      setFlash(req, 'error', res.locals.t('flash.quick.textRequired'));
      return res.redirect('/admin/status-rotation');
    }
    db.addStatusRotation(req.guildId, type, text);
    setFlash(req, 'success', res.locals.t('flash.common.added'));
    res.redirect('/admin/status-rotation');
  });

  router.post('/admin/status-rotation/:id/remove', (req, res) => {
    const removed = db.removeStatusRotation(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, removed ? 'success' : 'error', res.locals.t(removed ? 'flash.common.deleted' : 'flash.common.itemNotFound'));
    res.redirect('/admin/status-rotation');
  });

  router.get('/admin/maintenance', (req, res) => {
    const maintenance = db.getMaintenanceMode(req.guildId);
    const dashboardNotice = db.getDashboardNotice(req.guildId);
    const flagStates = db.getAllFeatureFlagStates(req.guildId);
    const featureFlags = FEATURE_FLAGS_MANIFEST.map((f) => ({
      ...f,
      enabled: flagStates.has(f.key) ? flagStates.get(f.key) : true,
    }));
    res.render('admin/maintenance', { title: res.locals.t('page.maintenance'), maintenance, dashboardNotice, featureFlags });
  });

  router.post('/admin/maintenance/settings', (req, res) => {
    db.setMaintenanceMode(req.guildId, req.body.enabled === 'on', (req.body.message || '').trim() || undefined);
    setFlash(req, 'success', res.locals.t('flash.quick.maintenanceSaved'));
    res.redirect('/admin/maintenance');
  });

  router.post('/admin/maintenance/notice', (req, res) => {
    db.setDashboardNotice(req.guildId, {
      message: (req.body.message || '').trim(),
      severity: req.body.severity,
      enabled: req.body.enabled === 'on',
    });
    setFlash(req, 'success', res.locals.t('flash.quick.noticeSaved'));
    res.redirect('/admin/maintenance');
  });

  router.post('/admin/maintenance/feature-flags', (req, res) => {
    const enabledKeys = new Set([].concat(req.body.enabled_features || []));
    for (const feature of FEATURE_FLAGS_MANIFEST) {
      db.setFeatureFlag(req.guildId, feature.key, enabledKeys.has(feature.key));
    }
    setFlash(req, 'success', res.locals.t('flash.quick.flagsSaved'));
    res.redirect('/admin/maintenance');
  });

};
