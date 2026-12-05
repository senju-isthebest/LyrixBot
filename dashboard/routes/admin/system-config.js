'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  const { CONFIG_MANIFEST, ALL_MANIFEST_KEYS } = require('../../../utils/configManifest');
  const { getEffectiveConfig, setConfig } = require('../../../utils/configResolver');
  const { validateConfigField } = require('../../../utils/configValidation');
  const { logError } = require('../../services/errorTracking');

  router.get('/admin/system-config', async (req, res) => {
    const effective = getEffectiveConfig(req.guildId, ALL_MANIFEST_KEYS);
    let roles = null;
    let channels = null;
    try {
      const [rolesRes, channelsRes] = await Promise.all([
        discordApi.getGuildRoles(req.guildId),
        discordApi.getGuildChannels(req.guildId),
      ]);
      roles = (rolesRes || []).filter(r => r.name !== '@everyone').sort((a, b) => (b.position ?? 0) - (a.position ?? 0));
      channels = (channelsRes || []).filter(c => [0, 5].includes(c.type)); // نصية + إعلانات فقط
    } catch (err) {
      logError('SystemConfigGuildFetch', err, { guildId: req.guildId }); // رجوع لصندوق نص
    }
    res.render('admin/system-config', {
      title: res.locals.t('page.systemConfig'),
      manifest: CONFIG_MANIFEST,
      effective,
      roles,
      channels,
    });
  });

  router.post('/admin/system-config/save', async (req, res) => {
    let guildRoleIds = null;
    let guildChannelIds = null;
    try {
      const [rolesRes, channelsRes] = await Promise.all([
        discordApi.getGuildRoles(req.guildId),
        discordApi.getGuildChannels(req.guildId),
      ]);
      guildRoleIds = new Set((rolesRes || []).map(r => String(r.id)));
      guildChannelIds = new Set((channelsRes || []).map(c => String(c.id)));
    } catch (err) {
      logError('SystemConfigValidateGuildRefs', err, { guildId: req.guildId });
    }

    const rejected = [];
    for (const group of CONFIG_MANIFEST) {
      for (const field of group.fields) {
        const raw = req.body[field.key];

        if (field.type === 'boolean') {
          if (req.body[`${field.key}_present`] === undefined) continue;
          setConfig(req.guildId, field.key, raw === '1');
          continue;
        }

        const result = validateConfigField(field, raw, { guildRoleIds, guildChannelIds });
        if (result.skip) continue;
        if (!result.ok) { rejected.push(field.key); continue; }
        setConfig(req.guildId, field.key, result.value);
      }
    }

    if (rejected.length) {
      setFlash(req, 'error', res.locals.t('flash.sysconfig.partial', { keys: rejected.join(', ') }));
    } else {
      setFlash(req, 'success', res.locals.t('flash.sysconfig.saved'));
    }
    res.redirect('/admin/system-config');
  });

  router.post('/admin/system-config/:key/reset', (req, res) => {
    const key = req.params.key;
    if (!ALL_MANIFEST_KEYS.includes(key)) {
      setFlash(req, 'error', res.locals.t('flash.sysconfig.invalidKey'));
      return res.redirect('/admin/system-config');
    }
    setConfig(req.guildId, key, '');
    setFlash(req, 'success', res.locals.t('flash.sysconfig.reset', { key }));
    res.redirect('/admin/system-config');
  });

};
