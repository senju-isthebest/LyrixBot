'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  const crypto = require('crypto');

  router.get('/admin/api-keys', (req, res) => {
    const keys = db.getGuildApiKeys(req.guildId);
    res.render('admin/api-keys', { title: res.locals.t('page.apiKeys'), keys });
  });

  router.post('/admin/api-keys/create', (req, res) => {
    const label = (req.body.label || '').trim() || null;
    const scopes = Array.isArray(req.body.scopes) ? req.body.scopes : (req.body.scopes ? [req.body.scopes] : ['read']);
    const validScopes = scopes.filter(s => ['read', 'write'].includes(s));

    const rawKey = `lyrix_${crypto.randomBytes(24).toString('hex')}`;
    const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');

    db.addApiKey(req.guildId, keyHash, label, validScopes.length ? validScopes : ['read'], req.session.user?.id);

    res.render('admin/api-key-created', { title: res.locals.t('page.apiKeyCreated'), rawKey, label });
  });

  router.post('/admin/api-keys/:id/revoke', (req, res) => {
    const revoked = db.revokeApiKey(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, revoked ? 'success' : 'error', res.locals.t(revoked ? 'flash.integrations.keyRevoked' : 'flash.integrations.keyNotFound'));
    res.redirect('/admin/api-keys');
  });

  router.get('/admin/rss-feeds', (req, res) => {
    const feeds = db.getGuildRssFeeds(req.guildId);
    res.render('admin/rss-feeds', { title: res.locals.t('page.rssFeeds'), feeds });
  });

  router.post('/admin/rss-feeds/add', (req, res) => {
    const feedUrl = (req.body.feed_url || '').trim();
    const channelId = (req.body.channel_id || '').trim();
    const label = (req.body.label || '').trim() || null;

    if (!/^https?:\/\/.+/.test(feedUrl) || !channelId) {
      setFlash(req, 'error', res.locals.t('flash.integrations.feedInvalid'));
      return res.redirect('/admin/rss-feeds');
    }

    db.addRssFeed(req.guildId, feedUrl, channelId, label);
    setFlash(req, 'success', res.locals.t('flash.integrations.feedAdded'));
    res.redirect('/admin/rss-feeds');
  });

  router.post('/admin/rss-feeds/:id/toggle', (req, res) => {
    const feeds = db.getGuildRssFeeds(req.guildId);
    const feed = feeds.find(f => f.id === parseInt(req.params.id, 10));
    if (feed) db.toggleRssFeed(feed.id, req.guildId, !feed.enabled);
    res.json({ ok: true, enabled: feed ? !feed.enabled : false });
  });

  router.post('/admin/rss-feeds/:id/remove', (req, res) => {
    const removed = db.removeRssFeed(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, removed ? 'success' : 'error', res.locals.t(removed ? 'flash.integrations.feedDeleted' : 'flash.integrations.feedNotFound'));
    res.redirect('/admin/rss-feeds');
  });

  router.get('/admin/stream-watchers', (req, res) => {
    const watchers = db.getGuildStreamWatchers(req.guildId);
    const twitchConfigured = !!(require('../../../utils/config').TWITCH_CLIENT_ID);
    res.render('admin/stream-watchers', { title: res.locals.t('page.streamWatchers'), watchers, twitchConfigured });
  });

  router.post('/admin/stream-watchers/add', (req, res) => {
    const channelHandle = (req.body.channel_handle || '').trim().toLowerCase();
    const announceChannelId = (req.body.announce_channel_id || '').trim();
    const roleId = (req.body.role_id || '').trim() || null;
    const messageTemplate = (req.body.message_template || '').trim() || undefined;

    if (!channelHandle || !announceChannelId) {
      setFlash(req, 'error', res.locals.t('flash.integrations.streamRequired'));
      return res.redirect('/admin/stream-watchers');
    }

    db.addStreamWatcher(req.guildId, 'twitch', channelHandle, announceChannelId, roleId, messageTemplate);
    setFlash(req, 'success', res.locals.t('flash.integrations.streamAdded'));
    res.redirect('/admin/stream-watchers');
  });

  router.post('/admin/stream-watchers/:id/remove', (req, res) => {
    const removed = db.removeStreamWatcher(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, removed ? 'success' : 'error', res.locals.t(removed ? 'flash.integrations.streamDeleted' : 'flash.integrations.streamNotFound'));
    res.redirect('/admin/stream-watchers');
  });

};
