'use strict';
const { validateRuleInput, MAX_ACTIVE_RULES, MAX_TOTAL_RULES } = require('../../utils/automationEngine');
const { TYPE_KEY_RE, MAX_TYPES_PER_GUILD } = require('../../utils/applyTypes');

const SNOWFLAKE = /^\d{17,20}$/;

function parseJson(v, fallback) {
  if (v && typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return fallback; }
}

/** @returns {'inserted'|'updated'|'skipped'} */
function restoreAutomationRuleRow(db, guildId, row) {
  if (!row || typeof row !== 'object') return 'skipped';
  const tc = parseJson(row.trigger_config, {}) || {};
  const acts = parseJson(row.actions, []);
  if (!Array.isArray(acts)) return 'skipped';
  const v = validateRuleInput({
    name: row.name, trigger_type: row.trigger_type,
    keyword: tc.keyword, match_mode: tc.matchMode, channel_id: tc.channelId,
    cooldown_seconds: row.cooldown_seconds,
    actions: acts.map(a => ({ type: a?.type, role_id: a?.roleId, channel_id: a?.channelId, text: a?.text, delay_seconds: a?.delaySeconds })),
  });
  if (v.error) return 'skipped';

  const existing = db.getAutomationRules(guildId).find(r => r.name === v.value.name && r.trigger_type === v.value.trigger_type);
  const wantActive = row.active === 1 || row.active === true;
  if (existing) {
    db.updateAutomationRule(guildId, existing.id, v.value);
    const activeNow = db.countAutomationRules(guildId, true) - (existing.active ? 1 : 0);
    db.setAutomationRuleActive(guildId, existing.id, wantActive && activeNow < MAX_ACTIVE_RULES);
    return 'updated';
  }
  if (db.countAutomationRules(guildId) >= MAX_TOTAL_RULES) return 'skipped';
  const id = db.createAutomationRule(guildId, v.value, 'backup-restore');
  if (!(wantActive && db.countAutomationRules(guildId, true) <= MAX_ACTIVE_RULES)) db.setAutomationRuleActive(guildId, id, false);
  return 'inserted';
}

function restoreApplyTypeRow(db, guildId, row) {
  if (!row || typeof row !== 'object') return 'skipped';
  const key = String(row.type_key || '');
  const label = String(row.label || '').trim();
  const buttonLabel = String(row.button_label || '').trim() || label;
  const modalTitle = String(row.modal_title || '').trim() || label;
  if (!TYPE_KEY_RE.test(key) || !label || label.length > 40 || buttonLabel.length > 80 || modalTitle.length > 45) return 'skipped';
  const roleIds = [...new Set((Array.isArray(parseJson(row.role_ids, [])) ? parseJson(row.role_ids, []) : []).map(String))];
  if (roleIds.length > 20 || roleIds.some(r => !SNOWFLAKE.test(r))) return 'skipped';
  const ch = row.review_channel_id == null || row.review_channel_id === '' ? null : String(row.review_channel_id);
  if (ch && !SNOWFLAKE.test(ch)) return 'skipped';
  const t = { type_key: key, label, button_label: buttonLabel, modal_title: modalTitle, review_channel_id: ch, role_ids: roleIds };
  if (Object.prototype.hasOwnProperty.call(row, 'cooldown_days')) {
    if (row.cooldown_days == null || row.cooldown_days === '') t.cooldown_days = null;
    else {
      const n = Number(row.cooldown_days);
      if (!Number.isInteger(n) || n < 0 || n > 365) return 'skipped';
      t.cooldown_days = n;
    }
  }
  if (Object.prototype.hasOwnProperty.call(row, 'approver_role_ids')) {
    const raw = parseJson(row.approver_role_ids, []);
    const ap = [...new Set((Array.isArray(raw) ? raw : []).map(String))];
    if (ap.length > 10 || ap.some(r => !SNOWFLAKE.test(r))) return 'skipped';
    t.approver_role_ids = ap;
  }
  const wantActive = row.active === 1 || row.active === true;

  if (db.getGuildApplyTypeRow(guildId, key)) {
    db.updateGuildApplyType(guildId, key, t);
    db.setGuildApplyTypeActive(guildId, key, wantActive);
    return 'updated';
  }
  if (db.countGuildApplyTypes(guildId) >= MAX_TYPES_PER_GUILD) return 'skipped';
  if (!db.createGuildApplyType(guildId, t, 'backup-restore')) return 'skipped';
  db.setGuildApplyTypeActive(guildId, key, wantActive);
  return 'inserted';
}

const QUESTION_KEY_RE = /^[a-z0-9_]{1,40}$/i;
const MAX_QUESTIONS_PER_TYPE = 5; // قيد مودالات ديسكورد (نفس منشئ النماذج)

function restoreApplyQuestionRows(db, guildId, rows) {
  const applyTypes = require('../../utils/applyTypes');
  let skipped = 0;
  const byType = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const type = row && typeof row === 'object' ? String(row.type || '') : '';
    const key = row && typeof row === 'object' ? String(row.question_key || '').trim() : '';
    const label = row && typeof row === 'object' ? String(row.label ?? '').trim() : '';
    if (!TYPE_KEY_RE.test(type) || !QUESTION_KEY_RE.test(key) || !label || label.length > 45 || !applyTypes.resolveType(guildId, type)) { skipped++; continue; }
    if (!byType.has(type)) byType.set(type, []);
    byType.get(type).push({ question_key: key, label, position: Number.isFinite(Number(row.position)) ? Number(row.position) : 0, active: row.active === 0 || row.active === false ? 0 : 1 });
  }
  let restored = 0;
  for (const [type, list] of byType) {
    list.sort((a, b) => a.position - b.position);
    const seen = new Set();
    const uniq = [];
    for (const q of list) { if (seen.has(q.question_key)) { skipped++; continue; } seen.add(q.question_key); uniq.push(q); }
    const use = uniq.filter(q => q.active).slice(0, MAX_QUESTIONS_PER_TYPE);
    skipped += uniq.length - use.length;
    if (use.length === 0) continue;
    db.replaceApplyQuestions(type, guildId, use.map(q => ({ question_key: q.question_key, label: q.label })));
    restored += use.length;
  }
  return { restored, skipped };
}

module.exports = { restoreAutomationRuleRow, restoreApplyTypeRow, restoreApplyQuestionRows };
