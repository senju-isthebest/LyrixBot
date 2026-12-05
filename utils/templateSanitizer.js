'use strict';

const COLOR_HEX_RE = /^[0-9a-fA-F]{6}$/;
const { CROSS_GUILD_REFERENCE_FIELDS } = require('./configManifest');

const { applyConfigOverrideRow } = require('./configOverrideImport');

const TEMPLATE_TABLES = {
  guild_settings: {
    idColumn: null,
    nullFields: ['welcome_channel_id', 'leave_channel_id', 'mod_log_channel_id', 'audit_log_channel_id'],
    jsonArrayFields: [],
  },
  command_settings: {
    idColumn: null,
    nullFields: [],
    jsonArrayFields: ['allowed_channel_ids', 'allowed_role_ids'],
  },
  level_roles: {
    idColumn: 'id',
    nullFields: ['role_id'],
    jsonArrayFields: [],
  },
  auto_responses: {
    idColumn: 'id',
    nullFields: [],
    jsonArrayFields: [],
  },
  config_overrides: {
    idColumn: null,
    nullFields: [],
    jsonArrayFields: [],
    dynamicNullFields: (row) => (CROSS_GUILD_REFERENCE_FIELDS.includes(row.key) ? ['value'] : []),
  },
  command_aliases: {
    idColumn: 'id',
    nullFields: [],
    jsonArrayFields: [],
  },
  webhook_relays: {
    idColumn: 'id',
    nullFields: [],
    jsonArrayFields: [],
    emptyStringFields: ['url'],
    special: (row) => ({ ...row, enabled: 0 }),
  },
  panels: {
    idColumn: 'id',
    nullFields: ['channel_id', 'message_id'],
    jsonArrayFields: [],
  },
  panel_buttons: {
    idColumn: 'id',
    nullFields: [],
    jsonArrayFields: [],
    dynamicNullFields: (row) => (['add_role', 'remove_role', 'toggle_role'].includes(row.action_type) ? ['action_value'] : []),
  },
  automod_custom_rules: {
    idColumn: 'id',
    nullFields: [],
    jsonArrayFields: ['exempt_role_ids'],
  },
  verification_settings: {
    idColumn: null,
    nullFields: ['channel_id', 'message_id', 'verified_role_id', 'unverified_role_id'],
    jsonArrayFields: [],
  },
  confession_settings: {
    idColumn: null,
    nullFields: ['channel_id', 'mod_log_channel_id'],
    jsonArrayFields: [],
  },
  slowmode_automation: {
    idColumn: null,
    nullFields: [],
    jsonArrayFields: [],
  },
};

const DEPENDENT_TABLES = {
  panel_buttons: { parentTable: 'panels', fkColumn: 'panel_id' },
};

function safeJsonParseArray(value) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function sanitizeRow(tableName, row, { preserveId = false } = {}) {
  const config = TEMPLATE_TABLES[tableName];
  if (!config) return { row, clearedFields: [] };

  let sanitized = { ...row };
  const clearedFields = [];

  if (config.idColumn && sanitized[config.idColumn] != null && !preserveId) {
    delete sanitized[config.idColumn];
  }

  for (const field of config.nullFields) {
    if (Object.prototype.hasOwnProperty.call(sanitized, field) && sanitized[field]) {
      clearedFields.push(field);
    }
    sanitized[field] = null;
  }

  for (const field of config.emptyStringFields || []) {
    if (Object.prototype.hasOwnProperty.call(sanitized, field) && sanitized[field]) {
      clearedFields.push(field);
    }
    sanitized[field] = '';
  }

  for (const field of config.jsonArrayFields) {
    if (Object.prototype.hasOwnProperty.call(sanitized, field)) {
      const arr = safeJsonParseArray(sanitized[field]);
      if (arr.length > 0) clearedFields.push(field);
      sanitized[field] = '[]';
    }
  }

  if (typeof config.dynamicNullFields === 'function') {
    const dynFields = config.dynamicNullFields(sanitized) || [];
    for (const field of dynFields) {
      if (Object.prototype.hasOwnProperty.call(sanitized, field) && sanitized[field]) {
        clearedFields.push(field);
      }
      sanitized[field] = field === 'value' ? JSON.stringify(null) : (typeof sanitized[field] === 'string' ? '' : null);
    }
  }

  if (typeof config.special === 'function') {
    sanitized = config.special(sanitized);
  }

  return { row: sanitized, clearedFields };
}

function buildTemplate({ guildId, guildName, tables }) {
  const template = {
    kind: 'lyrixbot-guild-template',
    version: 1,
    exportedAt: new Date().toISOString(),
    sourceGuildName: guildName || null,
    tables: {},
  };

  const parentTables = new Set(Object.values(DEPENDENT_TABLES).map((d) => d.parentTable));

  for (const [tableName, rows] of Object.entries(tables)) {
    if (!TEMPLATE_TABLES[tableName] && !DEPENDENT_TABLES[tableName]) continue;
    const preserveId = parentTables.has(tableName);
    template.tables[tableName] = rows.map((row) => sanitizeRow(tableName, row, { preserveId }).row);
  }

  return template;
}

function previewTemplate(template) {
  if (!template || typeof template !== 'object' || !template.tables) {
    throw new Error('صيغة قالب غير صحيحة — لازم يحتوي على tables.');
  }

  const summary = [];
  const skippedTables = [];

  for (const [tableName, rows] of Object.entries(template.tables)) {
    const isKnown = Boolean(TEMPLATE_TABLES[tableName] || DEPENDENT_TABLES[tableName]);
    if (!isKnown || !Array.isArray(rows)) {
      skippedTables.push(tableName);
      continue;
    }

    const clearedFieldCounts = {};
    for (const row of rows) {
      const { clearedFields } = sanitizeRow(tableName, row);
      for (const f of clearedFields) clearedFieldCounts[f] = (clearedFieldCounts[f] || 0) + 1;
    }

    summary.push({
      table: tableName,
      rowCount: rows.length,
      clearedFieldCounts,
      needsReview: Object.keys(clearedFieldCounts).length > 0,
    });
  }

  return { summary, skippedTables };
}

function applyTemplate(db, guildId, template) {
  if (!template || typeof template !== 'object' || !template.tables) {
    throw new Error('صيغة قالب غير صحيحة — لازم يحتوي على tables.');
  }

  const realColumnsCache = new Map();
  function getRealColumns(tableName) {
    if (!realColumnsCache.has(tableName)) {
      const cols = db.prepare(`PRAGMA table_info(${tableName})`).all().map((c) => c.name);
      realColumnsCache.set(tableName, new Set(cols));
    }
    return realColumnsCache.get(tableName);
  }

  const inserted = {};
  const skipped = {};
  let relinkRequired = 0;
  const panelIdMap = new Map(); // index بمصفوفة panels المرفوعة -> id الجديد الحقيقي

  const tx = db.transaction(() => {
    const orderedTables = Object.keys(template.tables).sort((a, b) => {
      const aDep = DEPENDENT_TABLES[a] ? 1 : 0;
      const bDep = DEPENDENT_TABLES[b] ? 1 : 0;
      return aDep - bDep;
    });

    for (const tableName of orderedTables) {
      const rows = template.tables[tableName];
      const config = TEMPLATE_TABLES[tableName];
      const dependent = DEPENDENT_TABLES[tableName];
      const isKnown = Boolean(config || dependent);

      if (!isKnown || !Array.isArray(rows)) {
        skipped[tableName] = (skipped[tableName] || 0) + (Array.isArray(rows) ? rows.length : 1);
        continue;
      }

      rows.forEach((rawRow, index) => {
        if (tableName === 'config_overrides') {
          const outcome = applyConfigOverrideRow(db, guildId, rawRow);
          if (outcome === 'inserted') inserted[tableName] = (inserted[tableName] || 0) + 1;
          else if (outcome === 'relink') relinkRequired += 1;
          else skipped[tableName] = (skipped[tableName] || 0) + 1;
          return;
        }

        // دفاع بعمق: نصفّر مرة ثانية بغض النظر عمّا وصل بالملف
        const { row: safeRow } = config ? sanitizeRow(tableName, rawRow) : { row: { ...rawRow } };
        const stamped = { ...safeRow };

        if (Object.prototype.hasOwnProperty.call(stamped, 'guild_id')) {
          stamped.guild_id = guildId; // فرض السيرفر الحالي دائماً
        }

        if (dependent && tableName === 'panel_buttons') {
          const newPanelId = panelIdMap.get(stamped.panel_id);
          if (newPanelId == null) {
            skipped[tableName] = (skipped[tableName] || 0) + 1;
            return;
          }
          stamped.panel_id = newPanelId;
        }

        delete stamped.id;

        const cols = Object.keys(stamped).filter((c) => getRealColumns(tableName).has(c) && c !== 'id');
        if (cols.length === 0) {
          skipped[tableName] = (skipped[tableName] || 0) + 1;
          return;
        }

        const placeholders = cols.map(() => '?').join(',');

        try {
          const hasNaturalKey = !config?.idColumn; // guild_id (+ ربما عمود ثاني) هو المفتاح الطبيعي
          let info;
          if (hasNaturalKey) {
            const updates = cols.filter((c) => c !== 'guild_id').map((c) => `${c} = excluded.${c}`).join(',');
            info = db.prepare(`
              INSERT INTO ${tableName} (${cols.join(',')}) VALUES (${placeholders})
              ON CONFLICT DO UPDATE SET ${updates || 'guild_id = excluded.guild_id'}
            `).run(...cols.map((c) => stamped[c]));
          } else {
            info = db.prepare(`INSERT INTO ${tableName} (${cols.join(',')}) VALUES (${placeholders})`).run(...cols.map((c) => stamped[c]));
          }

          inserted[tableName] = (inserted[tableName] || 0) + 1;

          if (tableName === 'panels') {
            panelIdMap.set(rawRow.id, info.lastInsertRowid);
          }
        } catch (err) {
          skipped[tableName] = (skipped[tableName] || 0) + 1;
        }
      });
    }
  });

  tx();

  return { inserted, skipped, relinkRequired };
}

module.exports = { TEMPLATE_TABLES, DEPENDENT_TABLES, buildTemplate, previewTemplate, applyTemplate, sanitizeRow };
