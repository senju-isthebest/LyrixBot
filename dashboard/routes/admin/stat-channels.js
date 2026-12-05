'use strict';

const { logError } = require('../../services/errorTracking');
const { isChannelInGuild } = require('../../services/guildChannelGuard');
const { STAT_CHANNEL_TYPES, computeStatValue, renderChannelName } = require('../../../utils/statChannels');

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, setFlash } = ctx;

  router.get('/admin/stat-channels', async (req, res) => {
    const items = db.getStatChannels(req.guildId);
    let channels = [];
    let apiError = null;
    try {
      channels = await discordApi.getGuildChannels(req.guildId);
    } catch (err) {
      const errorId = logError('StatChannelsList', err, { guildId: req.guildId });
      apiError = `${err.message} [${res.locals.t('errors.500.errorId')}: ${errorId}]`;
    }
    const channelNameById = new Map((channels || []).map(c => [String(c.id), c.name]));
    const rows = items.map(row => ({
      ...row,
      channelName: channelNameById.get(String(row.channel_id)) || null, // null = القناة لم تعد موجودة بهذا السيرفر
    }));
    res.render('admin/stat-channels', {
      title: res.locals.t('admin.statChannels.title'),
      rows, channels: channels || [], statTypes: STAT_CHANNEL_TYPES, apiError,
    });
  });

  router.post('/admin/stat-channels/create', async (req, res) => {
    const channelId = String(req.body.channel_id || '').trim();
    const statType = String(req.body.stat_type || '').trim();
    const nameTemplate = String(req.body.name_template || '').trim();

    if (!STAT_CHANNEL_TYPES.includes(statType)) {
      setFlash(req, 'error', res.locals.t('flash.stats.unsupportedType'));
      return res.redirect('/admin/stat-channels');
    }
    if (!nameTemplate.includes('{count}')) {
      setFlash(req, 'error', res.locals.t('flash.stats.templateNeedsCount'));
      return res.redirect('/admin/stat-channels');
    }
    try {
      if (!(await isChannelInGuild(discordApi, req.guildId, channelId))) {
        setFlash(req, 'error', res.locals.t('flash.stats.channelNotInGuild'));
        return res.redirect('/admin/stat-channels');
      }
      db.createStatChannel(req.guildId, channelId, statType, nameTemplate, req.session.user.id);
      setFlash(req, 'success', res.locals.t('flash.stats.added'));
    } catch (err) {
      if (String(err.message || '').includes('UNIQUE')) {
        setFlash(req, 'error', res.locals.t('flash.stats.alreadyLinked'));
      } else {
        const errorId = logError('StatChannelsCreate', err, { guildId: req.guildId });
        setFlash(req, 'error', `${res.locals.t('flash.stats.saveFailed')} [${res.locals.t('errors.500.errorId')}: ${errorId}]`);
      }
    }
    res.redirect('/admin/stat-channels');
  });

  router.post('/admin/stat-channels/:id/delete', (req, res) => {
    db.deleteStatChannel(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, 'success', res.locals.t('flash.stats.deleted'));
    res.redirect('/admin/stat-channels');
  });

  router.get('/admin/stat-channels/preview', async (req, res) => {
    const statType = String(req.query.stat_type || '');
    const nameTemplate = String(req.query.name_template || '');
    if (!STAT_CHANNEL_TYPES.includes(statType)) return res.status(400).json({ ok: false, error: 'invalid_stat_type' });
    try {
      const guild = await discordApi.getGuild(req.guildId);
      const value = computeStatValue({ memberCount: guild.approximate_member_count, premiumSubscriptionCount: guild.premium_subscription_count, approximatePresenceCount: guild.approximate_presence_count }, statType);
      res.json({ ok: true, value, name: renderChannelName(nameTemplate || '{count}', value ?? 0) });
    } catch (err) {
      const errorId = logError('StatChannelsPreview', err, { guildId: req.guildId });
      res.status(500).json({ ok: false, error: 'internal_error', errorId });
    }
  });
};
