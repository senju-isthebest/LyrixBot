'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { validateSafeRegex } = require('../../../utils/automodRegex');
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  const { RULE_TYPES, DOMAIN_RE } = require('../../../utils/automodRuleTypes');
  const CUSTOM_TAB = '/admin/automod?tab=custom';

  router.get('/admin/automod-custom', (req, res) => res.redirect(CUSTOM_TAB));

  const MAX_RULES_PER_GUILD = 50;
  const MAX_WORDS = 100;
  const MAX_WORD_LENGTH = 50;
  const MAX_EXEMPT_ROLES = 20;
  const MAX_SCOPE_CHANNELS = 50;
  const MAX_TIMEOUT_MINUTES = 40320; // 28 يوماً = حد ديسكورد للتايم آوت
  const THRESHOLD_RANGE = Object.fromEntries(Object.entries(RULE_TYPES).filter(([, v]) => v.range).map(([k, v]) => [k, v.range]));
  const SNOWFLAKE = /^\d{17,20}$/;

  router.post('/admin/automod-custom/add', async (req, res) => {
    const t = res.locals.t;
    const fail = (key) => { setFlash(req, 'error', t(key)); return res.redirect(CUSTOM_TAB); };

    const ruleType = String(req.body.rule_type || '').trim();
    if (!RULE_TYPES[ruleType]) return fail('admin.automodCustom.flash.invalidType');
    if (db.countCustomAutomodRules(req.guildId) >= MAX_RULES_PER_GUILD) return fail('admin.automodCustom.flash.limit');

    let config = {};
    if (ruleType === 'banned_words') {
      const words = [...new Set(String(req.body.config_value || '').split(/[,\u060C\n]/).map(s => s.trim()).filter(Boolean))];
      if (!words.length) return fail('admin.automodCustom.flash.wordsRequired');
      if (words.length > MAX_WORDS || words.some(w => w.length > MAX_WORD_LENGTH)) return fail('admin.automodCustom.flash.wordsTooMany');
      config = { words, matchMode: req.body.match_mode === 'whole' ? 'whole' : 'contains' };
    } else if (THRESHOLD_RANGE[ruleType]) {
      const raw = String(req.body.config_value || '').trim();
      if (raw) {
        const n = Number(raw);
        const [min, max] = THRESHOLD_RANGE[ruleType];
        if (!Number.isInteger(n) || n < min || n > max) return fail('admin.automodCustom.flash.thresholdInvalid');
        config = { threshold: n };
      }
    }

    if (ruleType === 'scam_links') {
      const domains = [...new Set(String(req.body.config_value || '').split(/[,\u060C\s]+/).map(x => x.trim().toLowerCase()).filter(Boolean))];
      if (domains.length > MAX_WORDS || domains.some(d => !DOMAIN_RE.test(d))) return fail('admin.automodCustom.flash.domainsInvalid');
      config = { blockedDomains: domains, blockShorteners: req.body.block_shorteners === 'on' };
    }

    if (ruleType === 'link_allowlist') {
      const domains = [...new Set(String(req.body.config_value || '').split(/[,\u060C\s]+/).map(x => x.trim().toLowerCase()).filter(Boolean))];
      if (!domains.length) return fail('admin.automodCustom.flash.allowlistRequired');
      if (domains.length > MAX_WORDS || domains.some(d => !DOMAIN_RE.test(d))) return fail('admin.automodCustom.flash.domainsInvalid');
      config = { allowedDomains: domains };
    }

    if (ruleType === 'regex_match') {
      const pattern = String(req.body.config_value || '').trim();
      const v = validateSafeRegex(pattern);
      if (!v.ok) return fail('admin.automodCustom.flash.regexInvalid');
      config = { pattern };
    }

    const channelMode = ['include', 'exclude'].includes(req.body.channel_mode) ? req.body.channel_mode : 'all';
    if (channelMode !== 'all') {
      const channelIds = [...new Set(String(req.body.channel_ids || '').split(/[,\s]+/).map(s => s.trim()).filter(Boolean))];
      if (!channelIds.length || channelIds.length > MAX_SCOPE_CHANNELS || channelIds.some(id => !SNOWFLAKE.test(id))) return fail('admin.automodCustom.flash.channelsInvalid');
      let guildChannels;
      try { guildChannels = await discordApi.getGuildChannels(req.guildId); } catch { return fail('admin.automodCustom.flash.channelsUnverified'); }
      const known = new Set((guildChannels || []).map(c => String(c.id)));
      if (!channelIds.every(id => known.has(id))) return fail('admin.automodCustom.flash.channelsInvalid');
      config = { ...config, channelMode, channelIds };
    }

    const action = ['delete', 'warn', 'timeout'].includes(req.body.action) ? req.body.action : 'delete';
    let timeoutMs = null;
    if (action === 'timeout') {
      const minutes = req.body.timeout_minutes === undefined || req.body.timeout_minutes === '' ? 10 : Number(req.body.timeout_minutes);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_TIMEOUT_MINUTES) return fail('admin.automodCustom.flash.timeoutInvalid');
      timeoutMs = minutes * 60000;
    }
    const exemptRoleIds = [...new Set(String(req.body.exempt_role_ids || '').split(',').map(s => s.trim()).filter(Boolean))];
    if (exemptRoleIds.length > MAX_EXEMPT_ROLES || exemptRoleIds.some(id => !SNOWFLAKE.test(id))) return fail('admin.automodCustom.flash.exemptInvalid');

    db.addCustomAutomodRule(req.guildId, ruleType, config, action, timeoutMs, exemptRoleIds);
    setFlash(req, 'success', t('admin.automodCustom.flash.added'));
    res.redirect(CUSTOM_TAB);
  });

  router.post('/admin/automod-custom/:id/toggle', (req, res) => {
    const rules = db.getCustomAutomodRules(req.guildId);
    const rule = rules.find(r => r.id === parseInt(req.params.id, 10));
    if (rule) db.updateCustomAutomodRule(rule.id, req.guildId, { enabled: !rule.enabled });
    res.json({ ok: true, enabled: rule ? !rule.enabled : false });
  });

  router.post('/admin/automod-custom/:id/remove', (req, res) => {
    const removed = db.removeCustomAutomodRule(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, removed ? 'success' : 'error', res.locals.t(removed ? 'admin.automodCustom.flash.removed' : 'admin.automodCustom.flash.notFound'));
    res.redirect(CUSTOM_TAB);
  });

  router.get('/admin/antiraid', (req, res) => {
    const settings = db.getAntiRaidSettings(req.guildId);
    const incidents = db.getRecentRaidIncidents(req.guildId, 20);
    res.render('admin/antiraid', { title: res.locals.t('admin.antiraid.title'), settings, incidents });
  });

  router.post('/admin/antiraid/preset', (req, res) => {
    const preset = require('../../../utils/raidPresets').getRaidPreset(String(req.body.preset || ''));
    if (!preset) {
      setFlash(req, 'error', res.locals.t('admin.antiraid.presetInvalid'));
      return res.redirect('/admin/antiraid');
    }
    db.setAntiRaidSettings(req.guildId, { enabled: true, ...preset });
    db.addActivityFeedEntry?.(req.guildId, `Anti-raid preset applied: ${String(req.body.preset)}`, '🚨');
    setFlash(req, 'success', res.locals.t('admin.antiraid.presetApplied'));
    res.redirect('/admin/antiraid');
  });

  router.post('/admin/antiraid/settings', (req, res) => {
    db.setAntiRaidSettings(req.guildId, {
      enabled: req.body.enabled === 'on',
      joinThreshold: parseInt(req.body.join_threshold, 10) || 10,
      windowSeconds: parseInt(req.body.window_seconds, 10) || 10,
      minAccountAgeHours: parseInt(req.body.min_account_age_hours, 10) || 0,
      action: ['lockdown', 'kick_new', 'verification_required'].includes(req.body.action) ? req.body.action : 'lockdown',
    });
    setFlash(req, 'success', res.locals.t('admin.antiraid.settingsSaved'));
    res.redirect('/admin/antiraid');
  });

};
