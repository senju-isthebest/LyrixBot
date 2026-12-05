'use strict';

const { logError } = require('../../services/errorTracking');
const { describeFetchError } = require('../../../utils/safeFetchErrors');
const { botT } = require('../../../utils/botI18n');

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  router.get('/admin/join-to-create', (req, res) => {
    const settings = db.getJoinToCreateSettings(req.guildId);
    res.render('admin/join-to-create', { title: res.locals.t('page.joinToCreate'), settings });
  });

  router.post('/admin/join-to-create/settings', (req, res) => {
    db.setJoinToCreateSettings(req.guildId, {
      enabled: req.body.enabled === 'on',
      triggerChannelId: (req.body.trigger_channel_id || '').trim() || null,
      categoryId: (req.body.category_id || '').trim() || null,
      nameTemplate: (req.body.name_template || '').trim() || botT(req.guildId, 'jtc.defaultName'),
      userLimit: parseInt(req.body.user_limit, 10) || 0,
    });
    setFlash(req, 'success', res.locals.t('flash.common.saved'));
    res.redirect('/admin/join-to-create');
  });

  router.post('/admin/staff-notes/:userId/add', (req, res) => {
    const content = (req.body.content || '').trim();
    if (!content) {
      setFlash(req, 'error', res.locals.t('flash.voice.contentRequired'));
      return res.redirect('back');
    }
    db.addStaffNote(req.guildId, req.params.userId, req.session.user?.id, content);
    setFlash(req, 'success', res.locals.t('flash.voice.noteSaved'));
    res.redirect(`/admin/search?q=${req.params.userId}`);
  });

  router.get('/admin/emojis', async (req, res) => {
    let emojis = [];
    let stickers = [];
    let apiError = null;

    try {
      emojis = await discordApi.listGuildEmojis(req.guildId);
      stickers = await discordApi.listGuildStickers(req.guildId);
    } catch (err) {
      const errorId = logError('EmojiList', err, { guildId: req.guildId });
      apiError = `${err.message} [${res.locals.t('errors.500.errorId')}: ${errorId}]`;
    }

    res.render('admin/emojis', { title: res.locals.t('page.emojis'), emojis, stickers, apiError });
  });

  router.post('/admin/emojis/add', async (req, res) => {
    const name = (req.body.name || '').trim().replace(/[^a-zA-Z0-9_]/g, '');
    const imageUrl = (req.body.image_url || '').trim();

    if (!name || !/^https?:\/\/.+/.test(imageUrl)) {
      setFlash(req, 'error', res.locals.t('flash.emojis.nameAndUrlRequired'));
      return res.redirect('/admin/emojis');
    }

    try {
      const { fetchRemoteImage } = require('../../../utils/safeFetch');
      const { buffer, contentType } = await fetchRemoteImage(imageUrl, { maxBytes: 256 * 1024 });
      const dataUri = `data:${contentType};base64,${buffer.toString('base64')}`;

      await discordApi.createGuildEmoji(req.guildId, name, dataUri);
      setFlash(req, 'success', res.locals.t('flash.emojis.added', { name }));
    } catch (err) {
      const errorId = logError('EmojiAdd', err, { guildId: req.guildId, name });
      setFlash(req, 'error', `${res.locals.t('flash.emojis.addFailed')} [${res.locals.t('errors.500.errorId')}: ${errorId}]: ${describeFetchError(err, res.locals.t)}`);
    }
    res.redirect('/admin/emojis');
  });

  router.post('/admin/emojis/:id/remove', async (req, res) => {
    try {
      await discordApi.deleteGuildEmoji(req.guildId, req.params.id);
      setFlash(req, 'success', res.locals.t('flash.emojis.deleted'));
    } catch (err) {
      const errorId = logError('EmojiRemove', err, { guildId: req.guildId, emojiId: req.params.id });
      setFlash(req, 'error', `${res.locals.t('flash.emojis.deleteFailed')} [${res.locals.t('errors.500.errorId')}: ${errorId}]: ${describeFetchError(err, res.locals.t)}`);
    }
    res.redirect('/admin/emojis');
  });

  router.post('/admin/stickers/:id/remove', async (req, res) => {
    try {
      await discordApi.deleteGuildSticker(req.guildId, req.params.id);
      setFlash(req, 'success', res.locals.t('flash.emojis.stickerDeleted'));
    } catch (err) {
      const errorId = logError('StickerRemove', err, { guildId: req.guildId, stickerId: req.params.id });
      setFlash(req, 'error', `${res.locals.t('flash.emojis.deleteFailed')} [${res.locals.t('errors.500.errorId')}: ${errorId}]: ${describeFetchError(err, res.locals.t)}`);
    }
    res.redirect('/admin/emojis');
  });

};
