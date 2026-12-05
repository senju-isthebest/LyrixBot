'use strict';
const applyConfig = require('./applyConfig');
const db = require('./database');
const { getConfig } = require('./configResolver');

const TYPE_KEY_RE = /^[a-z][a-z0-9_]{1,23}$/;
const MAX_TYPES_PER_GUILD = 10; // بانل الأزرار: صفّان × 5 أزرار

function fromStatic(key, t) {
  return { key, label: t.label, buttonLabel: t.buttonLabel, modalTitle: t.modalTitle, questions: t.questions || [], custom: false, active: true };
}
function fromRow(r) {
  return { key: r.type_key, label: r.label, buttonLabel: r.button_label, modalTitle: r.modal_title, questions: [], custom: true, active: r.active, reviewChannelId: r.review_channel_id || null, roleIds: r.role_ids, cooldownDays: r.cooldown_days ?? null, approverRoleIds: r.approver_role_ids || [] };
}

function effectiveCooldownDays(guildId, typeKey) {
  const row = db.getGuildApplyTypeRow(guildId, typeKey);
  if (row && row.cooldown_days != null) return row.cooldown_days;
  return getConfig(guildId, 'APPLY_COOLDOWN_DAYS') || 0;
}

/** هل لهذا السيرفر أنواع معرّفة بنفسه (فعّالة أو لا)؟ */
function hasCustomTypes(guildId) { return db.countGuildApplyTypes(guildId) > 0; }

function getApplicableTypes(guildId) {
  const rows = db.getGuildApplyTypeRows(guildId);
  const out = {};
  if (rows.length === 0) {
    for (const [k, t] of Object.entries(applyConfig.Types)) out[k] = fromStatic(k, t);
    return out;
  }
  for (const r of rows) if (r.active) out[r.type_key] = fromRow(r);
  return out;
}

function resolveType(guildId, typeKey) {
  const row = db.getGuildApplyTypeRow(guildId, typeKey);
  if (row) return fromRow(row);
  const st = applyConfig.Types[typeKey];
  return st ? fromStatic(typeKey, st) : undefined;
}

function getAllTypesForAdmin(guildId) {
  const rows = db.getGuildApplyTypeRows(guildId);
  if (rows.length === 0) return Object.entries(applyConfig.Types).map(([k, t]) => fromStatic(k, t));
  return rows.map(fromRow);
}

function getTypeQuestions(guildId, typeKey) {
  const dynamic = db.getApplyQuestions(typeKey, guildId);
  if (dynamic.length > 0) return dynamic.map(q => ({ id: q.question_key, label: q.label }));
  const row = db.getGuildApplyTypeRow(guildId, typeKey);
  if (row) return [];
  return applyConfig.Types[typeKey]?.questions || [];
}

function getReviewChannelId(guildId, typeKey) {
  const row = db.getGuildApplyTypeRow(guildId, typeKey);
  if (row) return row.review_channel_id || (applyConfig.Types[typeKey] ? applyConfig.getReviewChannelId(guildId, typeKey) : getConfig(guildId, 'APPLY_REVIEW_CHANNEL_ID')) || null;
  return applyConfig.getReviewChannelId(guildId, typeKey);
}

function getApprovedRoleIds(guildId, typeKey) {
  const row = db.getGuildApplyTypeRow(guildId, typeKey);
  if (row) {
    if (row.role_ids.length > 0) return row.role_ids;
    if (applyConfig.Types[typeKey]) return applyConfig.getApprovedRoleIds(guildId, typeKey);
    const o = getConfig(guildId, 'APPLY_APPROVED_ROLE_IDS');
    return Array.isArray(o) ? o : [];
  }
  return applyConfig.getApprovedRoleIds(guildId, typeKey);
}

function typesMapForAdmin(guildId) {
  return Object.fromEntries(getAllTypesForAdmin(guildId).map(t => [t.key, t]));
}

function panelButtonRows(types, isOpen) {
  const btns = Object.entries(types).slice(0, MAX_TYPES_PER_GUILD).map(([key, t]) => ({
    type: 2, style: 2, custom_id: `apply_button_${key}`, label: String(t.buttonLabel).slice(0, 80), disabled: !isOpen,
  }));
  const rows = [];
  for (let i = 0; i < btns.length; i += 5) rows.push({ type: 1, components: btns.slice(i, i + 5) });
  return rows;
}

module.exports = {
  effectiveCooldownDays,
  typesMapForAdmin, panelButtonRows,
  TYPE_KEY_RE, MAX_TYPES_PER_GUILD, hasCustomTypes, getApplicableTypes, resolveType, getAllTypesForAdmin,
  getTypeQuestions, getReviewChannelId, getApprovedRoleIds,
};
