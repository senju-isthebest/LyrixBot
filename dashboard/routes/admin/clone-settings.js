'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;
  const { logError } = require('../../services/errorTracking');

  const { BACKUP_TABLES, ID_BOUND_TABLES } = require('./_backup-tables');
  const { CROSS_GUILD_REFERENCE_FIELDS } = require('../../../utils/configManifest');
  const MESSAGE_BOUND_TABLES = ['panels', 'starboard_posts', 'reaction_roles'];
  const CLONE_TABLES = BACKUP_TABLES.filter(t => !MESSAGE_BOUND_TABLES.includes(t) && !ID_BOUND_TABLES.includes(t));

  const TABLE_LEVEL_REFERENCE_NOTES = {
    ticket_staff_members: 'أعضاء طاقم التذاكر الإضافي (user_id يخص أعضاء بالسيرفر المصدر، غالباً غير موجودين بالهدف)',
    level_roles: 'رتب نظام المستويات (role_id)',
    automod_custom_rules: 'الرتب المستثناة من قواعد الأوتومود المخصصة (exempt_role_ids)',
    command_settings: 'قيود القنوات/الرتب على أوامر معيّنة (allowed_channel_ids / allowed_role_ids)',
  };

  router.get('/admin/clone-settings', (req, res) => {
    res.render('admin/clone-settings', { title: res.locals.t('page.cloneSettings'), tables: CLONE_TABLES });
  });

  router.post('/admin/clone-settings', csrfProtection, adminActionLimiter, async (req, res) => {
    const sourceGuildId = (req.body.sourceGuildId || '').trim();
    const targetGuildId = req.guildId;

    if (!sourceGuildId) {
      setFlash(req, 'error', res.locals.t('flash.clone.pickSource'));
      return res.redirect('/admin/clone-settings');
    }
    if (sourceGuildId === targetGuildId) {
      setFlash(req, 'error', res.locals.t('flash.clone.sameServer'));
      return res.redirect('/admin/clone-settings');
    }

    try {
      const allowed = await discordApi.listManageableSharedGuilds(req.session.user.accessToken);
      if (!allowed.some(g => g.id === sourceGuildId)) {
        throw new Error('CLONE_NOT_ALLOWED');
      }

      let totalCloned = 0;
      const clonedReferenceFields = new Set();
      const clonedReferenceTables = new Set();
      const tx = db.db.transaction(() => {
        for (const table of CLONE_TABLES) {
          const rows = db.db.prepare(`SELECT * FROM ${table} WHERE guild_id = ?`).all(sourceGuildId);
          for (const row of rows) {
            const clone = { ...row, guild_id: targetGuildId };
            delete clone.id;
            const cols = Object.keys(clone);
            const placeholders = cols.map(() => '?').join(',');
            try {
              db.db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${placeholders})`)
                .run(...cols.map(c => clone[c]));
              totalCloned++;
              if (table === 'config_overrides' && CROSS_GUILD_REFERENCE_FIELDS.includes(row.key)) {
                clonedReferenceFields.add(row.key);
              }
              if (TABLE_LEVEL_REFERENCE_NOTES[table]) {
                clonedReferenceTables.add(table);
              }
            } catch (err) {
              logError('CloneSettingsRow', err, { table, sourceGuildId, targetGuildId });
            }
          }
        }
      });
      tx();

      const warnings = [];
      if (clonedReferenceFields.size > 0) {
        warnings.push(res.locals.t('flash.clone.resetIds', { fields: [...clonedReferenceFields].join(', ') }));
      }
      for (const table of clonedReferenceTables) {
        warnings.push(TABLE_LEVEL_REFERENCE_NOTES[table]);
      }
      const excludedNote = res.locals.t('flash.clone.excluded', { tables: MESSAGE_BOUND_TABLES.join(', ') });
      const warningText = warnings.length > 0
        ? ` ⚠️ ${res.locals.t('flash.clone.needsReset', { warnings: warnings.join(' | ') })} ${excludedNote}`
        : ` ${excludedNote}`;
      setFlash(req, 'success', `${res.locals.t('flash.clone.done', { n: totalCloned })}${warningText}`);
    } catch (err) {
      const errorId = logError('CloneSettings', err, { sourceGuildId, targetGuildId });
      setFlash(req, 'error', `${err.message === 'CLONE_NOT_ALLOWED' ? res.locals.t('flash.clone.notAllowed') : `${res.locals.t('flash.clone.failed')} [${res.locals.t('errors.500.errorId')}: ${errorId}] ${err.message}`}`);
    }
    res.redirect('/admin/clone-settings');
  });

  module.exports = router;
};
