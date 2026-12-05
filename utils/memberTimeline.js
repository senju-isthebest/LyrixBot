'use strict';
const db = require('./database');

const SNOWFLAKE = /^\d{15,25}$/;
const AUDIT_TYPES = ['member_join', 'member_leave', 'ban_add', 'ban_remove'];

function isSnowflake(v) { return typeof v === 'string' && SNOWFLAKE.test(v); }

function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }

function getMemberTimeline(guildId, userId, limit = 200) {
  if (!guildId || !isSnowflake(String(userId))) return { userId: String(userId), events: [], counts: {} };
  const cap = Math.max(1, Math.min(500, Number(limit) || 200));
  const d = db.db;
  const events = [];

  for (const c of d.prepare('SELECT case_number, action_type, moderator_id, reason, created_at FROM mod_cases WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC, case_number DESC LIMIT ?').all(guildId, userId, cap)) {
    events.push({ at: c.created_at, kind: `case:${c.action_type}`, actor: c.moderator_id, text: c.reason || '', ref: c.case_number });
  }
  for (const n of d.prepare('SELECT id, author_id, content, created_at FROM staff_notes WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT ?').all(guildId, userId, cap)) {
    events.push({ at: n.created_at, kind: 'note', actor: n.author_id, text: n.content, ref: n.id });
  }
  for (const a of d.prepare('SELECT id, reason, status, reviewed_by, review_note, created_at, reviewed_at FROM ban_appeals WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT ?').all(guildId, userId, cap)) {
    events.push({ at: a.created_at, kind: 'appeal', actor: null, text: a.reason, ref: a.id });
    if (a.status !== 'pending' && a.reviewed_at) events.push({ at: a.reviewed_at, kind: `appeal_${a.status}`, actor: a.reviewed_by, text: a.review_note || '', ref: a.id });
  }
  const w = d.prepare('SELECT reason, added_by, created_at FROM watchlist WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
  if (w) events.push({ at: w.created_at, kind: 'watchlist', actor: w.added_by, text: w.reason || '', ref: null });

  const ph = AUDIT_TYPES.map(() => '?').join(',');
  for (const e of d.prepare(`SELECT id, event_type, actor_id, details, created_at FROM server_audit_log WHERE guild_id = ? AND target_id = ? AND event_type IN (${ph}) ORDER BY id DESC LIMIT ?`).all(guildId, userId, ...AUDIT_TYPES, cap)) {
    const det = safeJson(e.details);
    events.push({ at: e.created_at, kind: e.event_type, actor: e.actor_id, text: det && typeof det.reason === 'string' ? det.reason : '', ref: e.id });
  }

  events.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const counts = {};
  for (const e of events) counts[e.kind] = (counts[e.kind] || 0) + 1;
  return { userId, events: events.slice(0, cap), counts };
}

module.exports = { getMemberTimeline, isSnowflake };
