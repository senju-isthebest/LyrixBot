'use strict';

const { computeSetupCompletion, computeSetupChecklist } = require('../../../utils/setupCompletion');

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  router.get('/admin/setup-wizard', (req, res) => {
    const guildId = req.guildId;
    const t = res.locals.t;
    const { groups, percent, doneItems, totalItems } = computeSetupChecklist(guildId);
    const checklist = groups.map(g => ({
      group: t(`admin.setupWizard.group.${g.groupKey}`),
      items: g.items.map(i => ({ label: t(`admin.setupWizard.item.${i.labelKey}`), done: i.done, link: i.link })),
    }));

    res.render('admin/setup-wizard', { title: `🧭 ${t('nav.setupWizard')}`, checklist, percent, doneItems, totalItems });
  });

  router.get('/admin', (req, res) => {
    const leaderboardCount = db.getLeaderboardCount(req.guildId);
    const pendingCount = db.getUnpublishedAcceptedApplications(req.guildId).length;
    const blacklistCount = db.getBlacklist(req.guildId).length;
    const absenceCount = db.getAllActiveAbsences(req.guildId).length;

    const branded = !!db.getGuildBotProfile(req.guildId);
    const setup = computeSetupCompletion(req.guildId, branded);

    res.render('admin/dashboard', {
      title: res.locals.t('admin.dashboard'),
      leaderboardCount, pendingCount, blacklistCount, absenceCount, setup,
    });
  });

  const { getCommandCatalog } = require('../../../utils/commandCatalog');
  const CMD_SNOWFLAKE = /^\d{17,20}$/;
  const MAX_CMD_SCOPE_IDS = 25;
  const MAX_BULK = 200;

  const knownCommand = (name) => getCommandCatalog().some(c => c.name === name);

  router.get('/admin/commands', (req, res) => {
    const catalog = getCommandCatalog();
    const settingsMap = new Map(db.getAllCommandSettings(req.guildId).map(s => [s.command_name, s]));
    const usageMap = new Map(db.getCommandUsageStats(req.guildId, 30).map(u => [u.command_name, u]));
    const commands = catalog.map(({ name, category }) => ({
      ...(settingsMap.get(name) || { command_name: name, enabled: 1, allowed_channel_ids: [], allowed_role_ids: [], cooldown_seconds: 3 }),
      category,
      usage: usageMap.get(name) || { uses: 0, errors: 0, avgLatencyMs: 0 },
    }));
    const categories = [...new Set(catalog.map(c => c.category))].sort();
    res.render('admin/commands', { title: res.locals.t('admin.commands.title'), commands, categories });
  });

  router.post('/admin/commands/:name/toggle', (req, res) => {
    if (!knownCommand(req.params.name)) return res.status(404).json({ ok: false });
    const current = db.getCommandSettings(req.params.name, req.guildId);
    db.setCommandEnabled(req.params.name, req.guildId, !current.enabled);
    res.json({ ok: true, enabled: !current.enabled });
  });

  router.post('/admin/commands/bulk', (req, res) => {
    const action = ['enable', 'disable', 'reset'].includes(req.body.action) ? req.body.action : null;
    const names = [...new Set([].concat(req.body.names || []).map(String))];
    if (!action || names.length === 0 || names.length > MAX_BULK || !names.every(knownCommand)) return res.status(400).json({ ok: false });
    const count = db.bulkUpdateCommandSettings(names, req.guildId, action);
    res.json({ ok: true, count });
  });

  router.post('/admin/commands/:name/reset', (req, res) => {
    if (!knownCommand(req.params.name)) return res.status(404).json({ ok: false });
    db.resetCommandSettings(req.params.name, req.guildId);
    res.json({ ok: true });
  });

  router.post('/admin/commands/:name/restrict', async (req, res) => {
    const name = req.params.name;
    if (!knownCommand(name)) return res.status(404).json({ ok: false });
    const parse = (v) => [...new Set(String(v || '').split(',').map(s => s.trim()).filter(Boolean))];
    const channelIds = parse(req.body.channelIds);
    const roleIds = parse(req.body.roleIds);
    const bad = (ids) => ids.length > MAX_CMD_SCOPE_IDS || ids.some(id => !CMD_SNOWFLAKE.test(id));
    if (bad(channelIds) || bad(roleIds)) return res.status(400).json({ ok: false, error: 'invalid_ids' });

    let cooldown = null;
    if (req.body.cooldown !== undefined && req.body.cooldown !== '') {
      if (!/^\d+$/.test(String(req.body.cooldown)) || Number(req.body.cooldown) > 3600) return res.status(400).json({ ok: false, error: 'invalid_cooldown' });
      cooldown = Number(req.body.cooldown);
    }

    if (channelIds.length || roleIds.length) {
      try {
        if (channelIds.length) {
          const chs = new Set((await discordApi.getGuildChannels(req.guildId)).map(c => String(c.id)));
          if (!channelIds.every(id => chs.has(id))) return res.status(400).json({ ok: false, error: 'unknown_channel' });
        }
        if (roleIds.length) {
          const rls = new Set((await discordApi.getGuildRoles(req.guildId)).map(r => String(r.id)));
          if (!roleIds.every(id => rls.has(id))) return res.status(400).json({ ok: false, error: 'unknown_role' });
        }
      } catch { return res.status(503).json({ ok: false, error: 'unverified' }); }
    }

    db.db.transaction(() => {
      db.setCommandRestrictions(name, req.guildId, channelIds, roleIds);
      if (cooldown !== null) db.setCommandCooldown(name, req.guildId, cooldown);
    })();
    setFlash(req, 'success', `تم تحديث إعدادات /${name}`);
    res.json({ ok: true });
  });

};
