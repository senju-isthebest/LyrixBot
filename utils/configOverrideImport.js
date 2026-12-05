'use strict';
const { CONFIG_MANIFEST, CROSS_GUILD_REFERENCE_FIELDS } = require('./configManifest');
const { validateConfigField } = require('./configValidation');

const MANIFEST_FIELD_BY_KEY = new Map(CONFIG_MANIFEST.flatMap((g) => g.fields).map((f) => [f.key, f]));

/** @returns {'inserted'|'relink'|'skipped'} */
function applyConfigOverrideRow(db, guildId, rawRow, { allowReferences = false } = {}) {
  const key = typeof rawRow?.key === 'string' ? rawRow.key : null;
  const field = key ? MANIFEST_FIELD_BY_KEY.get(key) : null;
  if (!field) return 'skipped';
  const isReference = CROSS_GUILD_REFERENCE_FIELDS.includes(key);
  if (isReference && !allowReferences) return 'relink';

  let parsed;
  try { parsed = JSON.parse(rawRow.value); } catch { return 'skipped'; }

  let value;
  if (field.type === 'boolean') {
    if (typeof parsed !== 'boolean') return 'skipped';
    value = parsed;
  } else if (field.type === 'number') {
    if (typeof parsed !== 'number') return 'skipped';
    const check = validateConfigField(field, String(parsed));
    if (!check.ok || check.value === '') return 'skipped';
    value = check.value;
  } else if (field.type === 'roleList' || field.type === 'channelList') {
    if (!Array.isArray(parsed) || !parsed.every((v) => typeof v === 'string')) return 'skipped';
    const check = validateConfigField(field, parsed);
    if (!check.ok || check.value.length === 0) return 'skipped';
    value = check.value;
  } else {
    if (typeof parsed !== 'string') return 'skipped';
    const check = validateConfigField(field, parsed);
    if (!check.ok || check.value === '') return 'skipped';
    value = check.value;
  }

  db.prepare(`
    INSERT INTO config_overrides (guild_id, key, value, updated_at) VALUES (?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(guildId, key, JSON.stringify(value));
  return 'inserted';
}

module.exports = { applyConfigOverrideRow, MANIFEST_FIELD_BY_KEY };
