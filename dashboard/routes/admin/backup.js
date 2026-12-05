'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;
  const { logError } = require('../../services/errorTracking');
  const { applyConfigOverrideRow } = require('../../../utils/configOverrideImport');

  const { BACKUP_TABLES } = require('./_backup-tables');
  const { restoreAutomationRuleRow, restoreApplyTypeRow, restoreApplyQuestionRows } = require('../../services/backupRestoreRows');
  const GUILD_AGNOSTIC_TABLES = [];

  router.get('/admin/backup', (req, res) => {
    res.render('admin/backup', { title: res.locals.t('page.backup'), tables: BACKUP_TABLES });
  });

  router.get('/admin/backup/export.json', (req, res) => {
    const guildId = req.guildId;
    const backup = { exportedAt: new Date().toISOString(), guildId, tables: {} };

    for (const table of BACKUP_TABLES) {
      try {
        backup.tables[table] = GUILD_AGNOSTIC_TABLES.includes(table)
          ? db.db.prepare(`SELECT * FROM ${table}`).all()
          : db.db.prepare(`SELECT * FROM ${table} WHERE guild_id = ?`).all(guildId);
      } catch (err) {
        backup.tables[table] = { error: err.message };
      }
    }

    try {
      backup.tables.panel_buttons = db.db.prepare(`
        SELECT pb.* FROM panel_buttons pb
        JOIN panels p ON p.id = pb.panel_id
        WHERE p.guild_id = ?
      `).all(guildId);
    } catch (err) {
      backup.tables.panel_buttons = { error: err.message };
    }

    res.setHeader('Content-Disposition', `attachment; filename="lyrixbot-backup-${Date.now()}.json"`);
    res.setHeader('Content-Type', 'application/json');
    res.send(JSON.stringify(backup, null, 2));
  });

  const DRY_RUN_ROLLBACK = new Error('dry-run rollback');
  function i18nDry(res, ok, skipped) {
    const tr = typeof res.locals.t === 'function' ? res.locals.t : (k) => k;
    return String(tr('admin.backup.dryRunResult')).replace('{ok}', ok).replace('{skipped}', skipped);
  }

  router.post('/admin/backup/import', (req, res) => {
    const guildId = req.guildId;
    const dryRun = req.body.dry_run === '1';
    try {
      const backup = JSON.parse(req.body.backup_json || '{}');
      if (!backup.tables) throw new Error('صيغة نسخة احتياطية غير صحيحة.');

      const realColumnsCache = new Map();
      function getRealColumns(tableName) {
        if (!realColumnsCache.has(tableName)) {
          const cols = db.db.prepare(`PRAGMA table_info(${tableName})`).all().map(c => c.name);
          realColumnsCache.set(tableName, new Set(cols));
        }
        return realColumnsCache.get(tableName);
      }

      function idBelongsToAnotherGuild(table, id) {
        if (id == null) return false;
        const existing = db.db.prepare(`SELECT guild_id FROM ${table} WHERE id = ?`).get(id);
        return Boolean(existing) && existing.guild_id !== guildId;
      }

      let restoredRows = 0;
      const skipped = {};
      const restoredByTable = {};

      let deferredApplyQuestions = null; // تُسترجع بعد apply_types مهما كان ترتيب الملف
      const tx = db.db.transaction(() => {
        for (const [table, rows] of Object.entries(backup.tables)) {
          const isKnownTable = BACKUP_TABLES.includes(table) || table === 'panel_buttons';
          if (!isKnownTable || !Array.isArray(rows)) {
            skipped[table] = (skipped[table] || 0) + (Array.isArray(rows) ? rows.length : 1);
            continue;
          }

          if (table === 'apply_questions') { deferredApplyQuestions = rows; continue; }

          if (table === 'automation_rules' || table === 'apply_types') {
            const restore = table === 'automation_rules' ? restoreAutomationRuleRow : restoreApplyTypeRow;
            for (const row of rows) {
              const outcome = restore(db, guildId, row);
              if (outcome === 'skipped') skipped[table] = (skipped[table] || 0) + 1;
              else { restoredRows++; restoredByTable[table] = (restoredByTable[table] || 0) + 1; }
            }
            continue;
          }

          const tableHasIdColumn = getRealColumns(table).has('id');

          for (const row of rows) {
            if (table === 'config_overrides') {
              const outcome = applyConfigOverrideRow(db.db, guildId, row, { allowReferences: true });
              if (outcome === 'inserted') { restoredRows++; restoredByTable[table] = (restoredByTable[table] || 0) + 1; }
              else skipped[table] = (skipped[table] || 0) + 1;
              continue;
            }
            let stamped = { ...row };

            if (table === 'panel_buttons') {
              const ownerPanel = db.db.prepare('SELECT id FROM panels WHERE id = ? AND guild_id = ?').get(stamped.panel_id, guildId);
              if (!ownerPanel) {
                skipped[table] = (skipped[table] || 0) + 1;
                continue;
              }
              if (stamped.id != null) {
                const existingButton = db.db.prepare('SELECT panel_id FROM panel_buttons WHERE id = ?').get(stamped.id);
                if (existingButton && existingButton.panel_id !== stamped.panel_id) {
                  delete stamped.id;
                }
              }
            } else if (Object.prototype.hasOwnProperty.call(stamped, 'guild_id')) {
              stamped.guild_id = guildId; // فرض guild_id الحالي دايماً، تجاهل أي قيمة بالملف
              if (tableHasIdColumn && idBelongsToAnotherGuild(table, stamped.id)) {
                delete stamped.id;
              }
            }

            const cols = Object.keys(stamped).filter(c => getRealColumns(table).has(c));
            if (cols.length === 0) {
              skipped[table] = (skipped[table] || 0) + 1;
              continue;
            }
            const placeholders = cols.map(() => '?').join(',');
            const updates = cols.map(c => `${c} = excluded.${c}`).join(',');
            try {
              db.db.prepare(`
                INSERT INTO ${table} (${cols.join(',')}) VALUES (${placeholders})
                ON CONFLICT DO UPDATE SET ${updates}
              `).run(...cols.map(c => stamped[c]));
              restoredRows++;
              restoredByTable[table] = (restoredByTable[table] || 0) + 1;
            } catch {
              skipped[table] = (skipped[table] || 0) + 1;
            }
          }
        }
        if (deferredApplyQuestions !== null) {
          if (Array.isArray(deferredApplyQuestions)) {
            const r = restoreApplyQuestionRows(db, guildId, deferredApplyQuestions);
            if (r.restored) { restoredRows += r.restored; restoredByTable.apply_questions = r.restored; }
            if (r.skipped) skipped.apply_questions = (skipped.apply_questions || 0) + r.skipped;
          } else skipped.apply_questions = 1;
        }
        if (dryRun) throw DRY_RUN_ROLLBACK;
      });
      try { tx(); } catch (e) { if (e !== DRY_RUN_ROLLBACK) throw e; }

      const skippedTotal = Object.values(skipped).reduce((a, b) => a + b, 0);
      const skippedSummary = Object.entries(skipped).map(([t, n]) => `${t}: ${n}`).join('، ');
      const msg = skippedTotal > 0
        ? res.locals.t('flash.backup.restoredSkipped', { rows: restoredRows, skipped: skippedTotal, summary: skippedSummary })
        : res.locals.t('flash.backup.restored', { rows: restoredRows });
      if (dryRun) {
        const dryMsg = `${i18nDry(res, restoredRows, skippedTotal)}${skippedTotal > 0 ? ` (${skippedSummary})` : ''}`;
        setFlash(req, restoredRows > 0 ? 'success' : 'error', dryMsg);
      } else setFlash(req, restoredRows > 0 ? 'success' : 'error', msg);
    } catch (err) {
      const errorId = logError('BackupImport', err, { guildId });
      setFlash(req, 'error', `${res.locals.t('flash.backup.failed')} [${res.locals.t('errors.500.errorId')}: ${errorId}] ${err.message}`);
    }
    res.redirect('/admin/backup');
  });

};
