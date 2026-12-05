'use strict';
const engine = require('../../../utils/automationEngine');
const { isChannelInGuild } = require('../../services/guildChannelGuard');
const { logError } = require('../../services/errorTracking');

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, setFlash } = ctx;

  async function loadRefs(guildId) {
    try {
      const [channels, roles] = await Promise.all([discordApi.getGuildChannels(guildId), discordApi.getGuildRoles(guildId)]);
      return {
        channels: (channels || []).filter(c => c.type === 0).map(c => ({ id: String(c.id), name: c.name })),
        voiceChannels: (channels || []).filter(c => c.type === 2 || c.type === 13).map(c => ({ id: String(c.id), name: c.name })),
        allRoles: (roles || []).filter(r => r.name !== '@everyone' && !r.managed).map(r => ({ id: String(r.id), name: r.name })),
        roles: (roles || []).filter(r => r.name !== '@everyone' && !r.managed).map(r => ({ id: String(r.id), name: r.name, dangerous: engine.hasDangerousPermissions(r.permissions) })),
        rawRoles: roles || [], apiError: null,
      };
    } catch (err) {
      return { channels: [], voiceChannels: [], allRoles: [], roles: [], rawRoles: [], apiError: logError('AutomationsRefs', err, { guildId }) };
    }
  }

  router.get('/admin/automations', async (req, res) => {
    const refs = await loadRefs(req.guildId);
    const names = { channels: Object.fromEntries(refs.channels.map(c => [c.id, c.name])), roles: Object.fromEntries(refs.roles.map(r => [r.id, r.name])) };
    res.render('admin/automations', {
      title: res.locals.t('admin.automations.title'),
      rules: db.getAutomationRules(req.guildId), runs: db.getAutomationRuns(req.guildId, 30), names,
      channels: refs.channels, voiceChannels: refs.voiceChannels, allRoles: refs.allRoles, roles: refs.roles.filter(r => !r.dangerous),
      limits: { perRule: engine.MAX_RUNS_PER_RULE_HOUR, perGuild: engine.MAX_RUNS_PER_GUILD_HOUR, usedGuild: db.getAutomationBudgetUsage(req.guildId, 0), maxDepth: engine.MAX_CHAIN_DEPTH, autoDisable: engine.AUTO_DISABLE_AFTER_FAILURES },
      triggers: engine.TRIGGERS, actionsByTrigger: engine.ACTIONS_BY_TRIGGER, maxActions: engine.MAX_ACTIONS,
      delayed: db.getAutomationDelayedSummary(req.guildId, 20), delayedMax: db.AUTOMATION_DELAYED_MAX_PENDING,
      apiError: refs.apiError ? `#${refs.apiError}` : null,
    });
  });

  const back = (req, res, ok, key) => {
    setFlash(req, ok ? 'success' : 'error', res.locals.t(`admin.automations.flash.${key}`));
    return res.redirect('/admin/automations');
  };

  async function parse(req, excludeId = null) {
    const b = req.body;
    const actions = [];
    for (let i = 1; i <= engine.MAX_ACTIONS; i++) {
      actions.push({ type: b[`a${i}_type`], role_id: b[`a${i}_role`], channel_id: b[`a${i}_channel`], text: b[`a${i}_text`], delay_seconds: b[`a${i}_delay`] });
    }
    const parsed = engine.validateRuleInput({
      name: b.name, trigger_type: b.trigger_type, keyword: b.keyword, match_mode: b.match_mode, channel_id: b.trigger_channel, trigger_role: b.trigger_role,
      cooldown_seconds: b.cooldown_seconds, actions,
    });
    if (parsed.error) return parsed;
    const v = parsed.value;
    let channels, roles;
    try { [channels, roles] = await Promise.all([discordApi.getGuildChannels(req.guildId), discordApi.getGuildRoles(req.guildId)]); }
    catch { return { error: 'discordUnavailable' }; }
    const chIds = new Set((channels || []).map(c => String(c.id)));
    const roleMap = new Map((roles || []).map(r => [String(r.id), r]));
    if (v.trigger_config.channelId && !chIds.has(v.trigger_config.channelId)) return { error: 'invalidChannel' };
    if (v.trigger_config.roleId) { const tr = roleMap.get(v.trigger_config.roleId); if (!tr || tr.id === req.guildId) return { error: 'invalidRole' }; }
    for (const a of v.actions) {
      if (a.channelId && !chIds.has(a.channelId)) return { error: 'invalidChannel' };
      if (a.roleId) {
        const r = roleMap.get(a.roleId);
        if (!r || r.id === req.guildId || r.managed) return { error: 'invalidRole' };
        if (engine.hasDangerousPermissions(r.permissions)) return { error: 'dangerousRole' };
      }
    }
    if (findCycle(req.guildId, v, excludeId)) return { error: 'cycleDetected' };
    return parsed;
  }

  function findCycle(guildId, candidate, excludeId) {
    const others = db.getAutomationRules(guildId).filter(r => r.active && r.id !== excludeId);
    return engine.findRuleCycle(others, candidate);
  }

  router.post('/admin/automations/create', async (req, res) => {
    try {
      if (db.countAutomationRules(req.guildId) >= engine.MAX_TOTAL_RULES) return back(req, res, false, 'limit');
      if (db.countAutomationRules(req.guildId, true) >= engine.MAX_ACTIVE_RULES) return back(req, res, false, 'activeLimit');
      const parsed = await parse(req);
      if (parsed.error) return back(req, res, false, parsed.error);
      db.createAutomationRule(req.guildId, parsed.value, req.session.user.id);
      return back(req, res, true, 'created');
    } catch (err) { logError('AutomationsCreate', err, { guildId: req.guildId }); return back(req, res, false, 'serverError'); }
  });

  router.post('/admin/automations/:id/update', async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!db.getAutomationRule(req.guildId, id)) return back(req, res, false, 'notFound');
      const parsed = await parse(req, id);
      if (parsed.error) return back(req, res, false, parsed.error);
      db.updateAutomationRule(req.guildId, id, parsed.value);
      return back(req, res, true, 'updated');
    } catch (err) { logError('AutomationsUpdate', err, { guildId: req.guildId }); return back(req, res, false, 'serverError'); }
  });

  router.post('/admin/automations/:id/toggle', (req, res) => {
    const id = parseInt(req.params.id, 10);
    const rule = db.getAutomationRule(req.guildId, id);
    if (!rule) return back(req, res, false, 'notFound');
    const enable = req.body.state === 'on';
    if (enable && !rule.active && db.countAutomationRules(req.guildId, true) >= engine.MAX_ACTIVE_RULES) return back(req, res, false, 'activeLimit');
    if (enable && !rule.active && findCycle(req.guildId, rule, rule.id)) return back(req, res, false, 'cycleDetected');
    db.setAutomationRuleActive(req.guildId, id, enable);
    return back(req, res, true, enable ? 'enabled' : 'disabled');
  });
};
