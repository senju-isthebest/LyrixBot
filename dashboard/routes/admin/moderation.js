'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  router.get('/admin/moderation', (req, res) => {
    const modSettings = db.getModSettings(req.guildId);
    const recentWarnings = db.getRecentWarnings(req.guildId, 50);
    const recentActions = db.getRecentModActions(req.guildId, 50);
    const aliases = db.getCommandAliases(req.guildId);

    // حالة كل أمر نصي (مفعّل/معطّل) من نفس جدول command_settings
    const TEXT_COMMANDS = ['warn', 'timeout', 'untimeout', 'kick', 'ban', 'unban', 'purge'];
    const textCommandStates = TEXT_COMMANDS.map(name => {
      const s = db.getCommandSettings(`text_${name}`, req.guildId);
      return { name, enabled: !!s.enabled };
    });

    res.render('admin/moderation', {
      title: res.locals.t('nav.moderation'),
      modSettings, recentWarnings, recentActions, textCommandStates, aliases,
      aliasCommandKeys: ['warn', 'warnings', 'clearwarnings', 'timeout', 'untimeout', 'kick', 'ban', 'unban', 'purge'],
    });
  });

  router.post('/admin/moderation/settings', (req, res) => {
    db.setModSettings(req.guildId, {
      modLogChannelId: (req.body.mod_log_channel_id || '').trim(),
      textCommandsEnabled: req.body.text_commands_enabled === 'on',
      textCommandPrefix: (req.body.text_command_prefix || '!').trim().slice(0, 5) || '!',
      inviteTrackingEnabled: req.body.invite_tracking_enabled === 'on',
      suggestionCooldownSeconds: parseInt(req.body.suggestion_cooldown_seconds, 10) || 0,
    });
    setFlash(req, 'success', res.locals.t('flash.moderation.saved'));
    res.redirect('/admin/moderation');
  });

  router.post('/admin/moderation/text-commands/:name/toggle', (req, res) => {
    const key = `text_${req.params.name}`;
    const current = db.getCommandSettings(key, req.guildId);
    db.setCommandEnabled(key, req.guildId, !current.enabled);
    res.json({ ok: true, enabled: !current.enabled });
  });

  router.post('/admin/moderation/warnings/:id/remove', (req, res) => {
    const removed = db.removeWarning(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, removed ? 'success' : 'error', res.locals.t(removed ? 'flash.moderation.warningDeleted' : 'flash.moderation.warningNotFound'));
    res.redirect('/admin/moderation');
  });

  router.post('/admin/moderation/aliases/add', (req, res) => {
    const commandKey = (req.body.command_key || '').trim();
    const alias = (req.body.alias || '').trim();
    const VALID_KEYS = ['warn', 'warnings', 'clearwarnings', 'timeout', 'untimeout', 'kick', 'ban', 'unban', 'purge'];

    if (!VALID_KEYS.includes(commandKey) || !alias) {
      setFlash(req, 'error', res.locals.t('flash.moderation.invalidData'));
      return res.redirect('/admin/moderation');
    }

    db.addCommandAlias(req.guildId, commandKey, alias);
    setFlash(req, 'success', res.locals.t('flash.moderation.aliasAdded', { alias, command: commandKey }));
    res.redirect('/admin/moderation');
  });

  router.post('/admin/moderation/aliases/:id/remove', (req, res) => {
    const removed = db.removeCommandAlias(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, removed ? 'success' : 'error', res.locals.t(removed ? 'flash.moderation.aliasDeleted' : 'flash.moderation.aliasNotFound'));
    res.redirect('/admin/moderation');
  });

};
