'use strict';
const applyTypes = require('../../../utils/applyTypes');
const { isChannelInGuild } = require('../../services/guildChannelGuard');
const { logError } = require('../../services/errorTracking');

const SNOWFLAKE = /^\d{17,20}$/;
const MAX_ROLES = 10;

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, setFlash } = ctx;

  async function loadGuildRefs(guildId) {
    try {
      const [channels, roles] = await Promise.all([discordApi.getGuildChannels(guildId), discordApi.getGuildRoles(guildId)]);
      return {
        channels: (channels || []).filter(c => c.type === 0).map(c => ({ id: String(c.id), name: c.name })),
        roles: (roles || []).filter(r => r.name !== '@everyone').map(r => ({ id: String(r.id), name: r.name })),
        apiError: null,
      };
    } catch (err) {
      return { channels: [], roles: [], apiError: logError('ApplyTypesRefs', err, { guildId }) };
    }
  }

  router.get('/admin/application-types', async (req, res) => {
    const refs = await loadGuildRefs(req.guildId);
    const types = applyTypes.getAllTypesForAdmin(req.guildId).map(t => ({
      ...t, questionCount: applyTypes.getTypeQuestions(req.guildId, t.key).length,
    }));
    res.render('admin/application-types', {
      title: res.locals.t('admin.applicationTypes.title'),
      types, usingDefaults: !applyTypes.hasCustomTypes(req.guildId), maxTypes: applyTypes.MAX_TYPES_PER_GUILD,
      channels: refs.channels, roles: refs.roles, apiError: refs.apiError ? `#${refs.apiError}` : null,
    });
  });

  async function parseFields(req) {
    const label = String(req.body.label || '').trim();
    const buttonLabel = String(req.body.button_label || '').trim() || label;
    const modalTitle = String(req.body.modal_title || '').trim() || label;
    if (!label || label.length > 40 || buttonLabel.length > 80 || modalTitle.length > 45) return { error: 'invalidFields' };

    const channelId = String(req.body.review_channel_id || '').trim();
    if (channelId) {
      if (!SNOWFLAKE.test(channelId)) return { error: 'invalidChannel' };
      let ok = false;
      try { ok = await isChannelInGuild(discordApi, req.guildId, channelId); } catch { return { error: 'discordUnavailable' }; }
      if (!ok) return { error: 'invalidChannel' };
    }

    const roleIds = [...new Set([].concat(req.body.role_ids || []).map(String).filter(Boolean))];
    if (roleIds.length > MAX_ROLES || roleIds.some(r => !SNOWFLAKE.test(r))) return { error: 'invalidRoles' };
    const approverIds = [...new Set([].concat(req.body.approver_role_ids || []).map(String).filter(Boolean))];
    if (approverIds.length > MAX_ROLES || approverIds.some(r => !SNOWFLAKE.test(r))) return { error: 'invalidRoles' };
    const cdRaw = String(req.body.cooldown_days ?? '').trim();
    let cooldownDays = null;
    if (cdRaw !== '') {
      if (!/^\d{1,3}$/.test(cdRaw) || Number(cdRaw) > 365) return { error: 'invalidCooldown' };
      cooldownDays = Number(cdRaw);
    }
    if (roleIds.length || approverIds.length) {
      let guildRoles;
      try { guildRoles = await discordApi.getGuildRoles(req.guildId); } catch { return { error: 'discordUnavailable' }; }
      const known = new Set((guildRoles || []).map(r => String(r.id)));
      if ([...roleIds, ...approverIds].some(r => !known.has(r))) return { error: 'invalidRoles' };
    }
    return { value: { label, button_label: buttonLabel, modal_title: modalTitle, review_channel_id: channelId || null, role_ids: roleIds, approver_role_ids: approverIds, cooldown_days: cooldownDays } };
  }

  const back = (req, res, kind, key) => {
    setFlash(req, kind === 'ok' ? 'success' : 'error', res.locals.t(`admin.applicationTypes.flash.${key}`));
    return res.redirect('/admin/application-types');
  };

  router.post('/admin/application-types/create', async (req, res) => {
    try {
      const typeKey = String(req.body.type_key || '').trim().toLowerCase();
      if (!applyTypes.TYPE_KEY_RE.test(typeKey)) return back(req, res, 'err', 'invalidKey');
      if (db.countGuildApplyTypes(req.guildId) >= applyTypes.MAX_TYPES_PER_GUILD) return back(req, res, 'err', 'limit');
      const parsed = await parseFields(req);
      if (parsed.error) return back(req, res, 'err', parsed.error);
      if (Object.keys(require('../../../utils/applyConfig').Types).includes(typeKey) && !db.getGuildApplyTypeRow(req.guildId, typeKey)) {
        return back(req, res, 'err', 'keyReserved');
      }
      const created = db.createGuildApplyType(req.guildId, { type_key: typeKey, ...parsed.value }, req.session.user.id);
      return back(req, res, created ? 'ok' : 'err', created ? 'created' : 'keyExists');
    } catch (err) {
      logError('ApplyTypesCreate', err, { guildId: req.guildId });
      return back(req, res, 'err', 'serverError');
    }
  });

  router.post('/admin/application-types/:key/update', async (req, res) => {
    try {
      const key = String(req.params.key);
      if (!db.getGuildApplyTypeRow(req.guildId, key)) return back(req, res, 'err', 'notFound');
      const parsed = await parseFields(req);
      if (parsed.error) return back(req, res, 'err', parsed.error);
      db.updateGuildApplyType(req.guildId, key, parsed.value);
      return back(req, res, 'ok', 'updated');
    } catch (err) {
      logError('ApplyTypesUpdate', err, { guildId: req.guildId });
      return back(req, res, 'err', 'serverError');
    }
  });

  router.post('/admin/application-types/:key/toggle', (req, res) => {
    const key = String(req.params.key);
    const row = db.getGuildApplyTypeRow(req.guildId, key);
    if (!row) return back(req, res, 'err', 'notFound');
    const enable = req.body.state === 'on';
    if (enable && applyTypes.getTypeQuestions(req.guildId, key).length === 0) return back(req, res, 'err', 'needsQuestions');
    db.setGuildApplyTypeActive(req.guildId, key, enable);
    return back(req, res, 'ok', enable ? 'enabled' : 'disabled');
  });

  router.post('/admin/application-types/adopt-defaults', (req, res) => {
    if (applyTypes.hasCustomTypes(req.guildId)) return back(req, res, 'err', 'alreadyCustom');
    const staticTypes = require('../../../utils/applyConfig').Types;
    const tx = db.db.transaction(() => {
      for (const [key, t] of Object.entries(staticTypes)) {
        db.createGuildApplyType(req.guildId, {
          type_key: key, label: t.label, button_label: t.buttonLabel, modal_title: t.modalTitle,
          review_channel_id: null, role_ids: [],
        }, req.session.user.id);
        if (db.getAllApplyQuestionsRaw(key, req.guildId).length === 0 && t.questions?.length) {
          db.replaceApplyQuestions(key, req.guildId, t.questions.map(q => ({ question_key: q.id, label: q.label })));
        }
      }
    });
    tx();
    return back(req, res, 'ok', 'adopted');
  });
};
