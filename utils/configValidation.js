'use strict';

const SNOWFLAKE_RE = /^\d{15,25}$/;

function validateConfigField(field, raw, ctx = {}) {
  if (field.type === 'boolean') return { skip: true }; // يُعالَج بمسار منفصل بالراوت (حقل hidden مرافق)
  if (raw === undefined) return { skip: true };

  if (field.type === 'number') {
    const trimmed = String(raw).trim();
    if (trimmed === '') return { ok: true, value: '' }; // فاضي = رجوع للقيمة الافتراضية
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return { ok: false, reason: 'not_a_number' };
    if (field.integer && !Number.isInteger(n)) return { ok: false, reason: 'not_an_integer' };
    if (field.min !== undefined && n < field.min) return { ok: false, reason: 'below_min' };
    if (field.max !== undefined && n > field.max) return { ok: false, reason: 'above_max' };
    return { ok: true, value: n };
  }

  if (field.type === 'select') {
    const v = String(Array.isArray(raw) ? raw[0] ?? '' : raw).trim();
    if (v === '') return { ok: true, value: '' }; // فاضي = رجوع للافتراضي
    return (field.options || []).includes(v) ? { ok: true, value: v } : { ok: false, reason: 'not_in_options' }; // قائمة بيضاء فقط
  }

  if (field.type === 'role' || field.type === 'channel') {
    const trimmed = String(Array.isArray(raw) ? raw[0] ?? '' : raw).trim();
    if (trimmed === '') return { ok: true, value: '' };
    const check = validateOneId(trimmed, field.type, ctx);
    return check.ok ? { ok: true, value: trimmed } : check;
  }

  if (field.type === 'roleList' || field.type === 'channelList') {
    const items = (Array.isArray(raw) ? raw : String(raw).split(','))
      .map((s) => String(s).trim()).filter(Boolean);
    const kind = field.type === 'roleList' ? 'role' : 'channel';
    const bad = [];
    for (const id of items) {
      const check = validateOneId(id, kind, ctx);
      if (!check.ok) bad.push(id);
    }
    if (bad.length) return { ok: false, reason: 'invalid_ids', badIds: bad };
    return { ok: true, value: items };
  }

  return { ok: true, value: String(Array.isArray(raw) ? raw[0] ?? '' : raw).trim() };
}

function validateOneId(id, kind, { guildRoleIds, guildChannelIds } = {}) {
  if (!SNOWFLAKE_RE.test(id)) return { ok: false, reason: 'not_a_snowflake' };
  const known = kind === 'role' ? guildRoleIds : guildChannelIds;
  if (known && !known.has(id)) return { ok: false, reason: 'not_in_guild' };
  return { ok: true };
}

module.exports = { validateConfigField, SNOWFLAKE_RE };
