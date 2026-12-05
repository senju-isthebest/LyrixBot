'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db } = ctx;
  const { OWNER_IDS } = require('../../../utils/config');
  const { checkSingleRssFeed } = require('../../../utils/rssRelay');
  const { checkSingleStreamWatcher } = require('../../../utils/streamWatcher');
  const { sendTestWebhook } = require('../../../utils/webhookRelay');
  const { logError } = require('../../services/errorTracking');

  router.get('/admin/integrations-health', (req, res) => {
    const health = db.getGuildIntegrationsHealth(req.guildId);
    const isOwner = OWNER_IDS.includes(req.session.user.id);
    const fleet = isOwner ? db.getFleetIntegrationsHealthSummary() : null;

    res.render('admin/integration-health', {
      title: '🩺 ' + res.locals.t('nav.integrationsHealth'),
      health,
      fleet,
      isOwner,
    });
  });

  router.post('/admin/integrations-health/rss/:id/retry', async (req, res) => {
    const feed = db.getGuildRssFeeds(req.guildId).find(f => f.id === parseInt(req.params.id, 10));
    if (!feed) return res.status(404).json({ ok: false, error: 'not_found' });

    try {
      const result = await checkSingleRssFeed(null, feed);
      res.json({ ok: true, ...result });
    } catch (err) {
      const errorId = logError('IntegrationHealth', err, { guildId: req.guildId, integrationId: req.params.id });
      res.status(500).json({ ok: false, error: 'internal_error', errorId });
    }
  });

  router.post('/admin/integrations-health/stream/:id/retry', async (req, res) => {
    const watcher = db.getGuildStreamWatchers(req.guildId).find(w => w.id === parseInt(req.params.id, 10));
    if (!watcher) return res.status(404).json({ ok: false, error: 'not_found' });

    try {
      const result = await checkSingleStreamWatcher(null, watcher);
      res.json({ ok: true, ...result });
    } catch (err) {
      const errorId = logError('IntegrationHealth', err, { guildId: req.guildId, integrationId: req.params.id });
      res.status(500).json({ ok: false, error: 'internal_error', errorId });
    }
  });

  router.post('/admin/integrations-health/webhook/:id/test', async (req, res) => {
    const relay = db.getWebhookRelays(req.guildId).find(r => r.id === parseInt(req.params.id, 10));
    if (!relay) return res.status(404).json({ ok: false, error: 'not_found' });

    try {
      const result = await sendTestWebhook(relay);
      res.json({ ok: true, ...result });
    } catch (err) {
      const errorId = logError('IntegrationHealth', err, { guildId: req.guildId, integrationId: req.params.id });
      res.status(500).json({ ok: false, error: 'internal_error', errorId });
    }
  });

};
