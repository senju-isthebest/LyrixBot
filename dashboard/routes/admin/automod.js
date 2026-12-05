'use strict';

const { logError } = require('../../services/errorTracking');
const { isSuperAdmin } = require('../../middleware/superAdmin');
const { RULE_TYPES } = require('../../../utils/automodRuleTypes');
const { botT } = require('../../../utils/botI18n');

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  const KNOWN_TRIGGERS = new Set([1, 3, 4, 5]);
  function friendlyTriggerType(code, t) {
    return KNOWN_TRIGGERS.has(code) ? t(`admin.automod.trigger.${code}`) : `${t('admin.automod.triggerUnknown')}${code}`;
  }

  router.get('/admin/automod', async (req, res) => {
    const t = res.locals.t;
    const canManageCustom = isSuperAdmin(req);
    const tab = req.query.tab === 'custom' ? 'custom' : 'native';
    if (tab === 'custom') {
      if (!canManageCustom) return res.status(403).render('errors/403', { title: '403', message: t('errors.403.superAdminOnly') });
      const ruleTypes = Object.fromEntries(Object.entries(RULE_TYPES).map(([k, v]) => [k, { label: `${v.emoji} ${t(`admin.automodCustom.type.${k}`)}` }]));
      return res.render('admin/automod', { title: t('admin.automod.title'), tab, canManageCustom, rules: db.getCustomAutomodRules(req.guildId), ruleTypes, apiError: null });
    }
    let rules = [];
    let apiError = null;
    try {
      rules = await discordApi.listAutoModRules(req.guildId);
      rules = rules.map(r => ({ ...r, triggerLabel: friendlyTriggerType(r.trigger_type, t) }));
    } catch (err) {
      const errorId = logError('AutoModList', err, { guildId: req.guildId });
      apiError = `${err.message} [${t('errors.500.errorId')}: ${errorId}]`;
    }
    res.render('admin/automod', { title: t('admin.automod.title'), tab, canManageCustom, rules, apiError });
  });

  router.post('/admin/automod/create-keyword', async (req, res) => {
    const keywords = (req.body.keywords || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 100);
    if (keywords.length === 0) {
      setFlash(req, 'error', res.locals.t('admin.automod.flash.keywordsRequired'));
      return res.redirect('/admin/automod');
    }

    try {
      await discordApi.createAutoModRule(req.guildId, {
        name: req.body.name || res.locals.t('admin.automod.defaultRuleName'),
        event_type: 1, // MESSAGE_SEND
        trigger_type: 1, // KEYWORD
        trigger_metadata: { keyword_filter: keywords },
        actions: [{ type: 1, metadata: { custom_message: botT(req.guildId, 'automod.nativeBlockMessage') } }], // BLOCK_MESSAGE
        enabled: true,
      });
      db.addActivityFeedEntry(req.guildId, res.locals.t('admin.automod.feedCreated'), '🛡️');
      setFlash(req, 'success', res.locals.t('admin.automod.flash.created'));
    } catch (err) {
      const errorId = logError('AutoModCreate', err, { guildId: req.guildId });
      setFlash(req, 'error', `${res.locals.t('admin.automod.flash.createFailed')} [${res.locals.t('errors.500.errorId')}: ${errorId}]`);
    }
    res.redirect('/admin/automod');
  });

  router.post('/admin/automod/:ruleId/toggle', async (req, res) => {
    try {
      const enabled = req.body.enabled === 'true';
      await discordApi.updateAutoModRule(req.guildId, req.params.ruleId, { enabled: !enabled });
      res.json({ ok: true });
    } catch (err) {
      const errorId = logError('AutoModToggle', err, { guildId: req.guildId, ruleId: req.params.ruleId });
      res.status(500).json({ ok: false, error: err.message, errorId });
    }
  });

  router.post('/admin/automod/:ruleId/delete', async (req, res) => {
    try {
      await discordApi.deleteAutoModRule(req.guildId, req.params.ruleId);
      setFlash(req, 'success', res.locals.t('admin.automod.flash.deleted'));
    } catch (err) {
      const errorId = logError('AutoModDelete', err, { guildId: req.guildId, ruleId: req.params.ruleId });
      setFlash(req, 'error', `${res.locals.t('admin.automod.flash.deleteFailed')} [${res.locals.t('errors.500.errorId')}: ${errorId}]`);
    }
    res.redirect('/admin/automod');
  });

};
