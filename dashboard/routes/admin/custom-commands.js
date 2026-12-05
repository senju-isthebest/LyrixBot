'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, setFlash } = ctx;
  const { RESERVED_TRIGGER_WORDS } = require('../../../utils/customCommandHandler');

  router.get('/admin/custom-commands', (req, res) => {
    const commands = db.getCustomCommands(req.guildId);
    res.render('admin/custom-commands', { title: res.locals.t('page.customCommands'), commands });
  });

  function parseCommandBody(body) {
    const splitIds = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
    return {
      trigger_word: (body.trigger_word || '').trim().toLowerCase().replace(/\s+/g, ''),
      response_type: body.response_type === 'embed' ? 'embed' : 'text',
      response_text: (body.response_text || '').trim(),
      embed_title: (body.embed_title || '').trim(),
      embed_description: (body.embed_description || '').trim(),
      embed_color: /^[0-9a-fA-F]{6}$/.test(body.embed_color || '') ? body.embed_color : '5865F2',
      allowed_channel_ids: splitIds(body.allowed_channel_ids),
      allowed_role_ids: splitIds(body.allowed_role_ids),
      enabled: body.enabled === 'on',
    };
  }

  function validate(data, t) {
    if (!data.trigger_word || !/^[a-z0-9_-]+$/.test(data.trigger_word)) {
      return t('flash.commands.nameInvalid');
    }
    if (RESERVED_TRIGGER_WORDS.has(data.trigger_word)) {
      return t('flash.commands.reserved', { word: data.trigger_word });
    }
    if (data.response_type === 'text' && !data.response_text) {
      return t('flash.commands.textRequired');
    }
    if (data.response_type === 'embed' && !data.embed_title && !data.embed_description) {
      return t('flash.commands.embedRequired');
    }
    return null;
  }

  router.post('/admin/custom-commands/create', (req, res) => {
    const data = parseCommandBody(req.body);
    const validationError = validate(data, res.locals.t);
    if (validationError) {
      setFlash(req, 'error', validationError);
      return res.redirect('/admin/custom-commands');
    }
    const result = db.createCustomCommand(req.guildId, data);
    if (result && result.error === 'duplicate_trigger') {
      setFlash(req, 'error', res.locals.t('flash.commands.duplicate', { word: data.trigger_word }));
    } else {
      setFlash(req, 'success', res.locals.t('flash.commands.added'));
    }
    res.redirect('/admin/custom-commands');
  });

  router.post('/admin/custom-commands/:id/update', (req, res) => {
    const id = parseInt(req.params.id, 10);
    const data = parseCommandBody(req.body);
    const validationError = validate(data, res.locals.t);
    if (validationError) {
      setFlash(req, 'error', validationError);
      return res.redirect('/admin/custom-commands');
    }
    const result = db.updateCustomCommand(id, req.guildId, data);
    if (result && result.error === 'duplicate_trigger') {
      setFlash(req, 'error', res.locals.t('flash.commands.duplicate', { word: data.trigger_word }));
    } else if (result && result.error === 'not_found') {
      setFlash(req, 'error', res.locals.t('flash.commands.notFound'));
    } else {
      setFlash(req, 'success', res.locals.t('flash.commands.saved'));
    }
    res.redirect('/admin/custom-commands');
  });

  router.post('/admin/custom-commands/:id/delete', (req, res) => {
    const id = parseInt(req.params.id, 10);
    const ok = db.deleteCustomCommand(id, req.guildId);
    setFlash(req, ok ? 'success' : 'error', res.locals.t(ok ? 'flash.commands.deleted' : 'flash.commands.notFound'));
    res.redirect('/admin/custom-commands');
  });
};
