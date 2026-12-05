'use strict';
const db = require('./database');

const MIN_GAP_MS = 5000;
const MIN_LENGTH = 5;
const CACHE_TTL_MS = 60_000;
const lastCounted = new Map(); // `${guildId}:${userId}` -> ts
const activeCache = new Map(); // guildId -> { at, has }

function hasActiveQuests(guildId, now, metric = 'messages') {
  let c = activeCache.get(guildId);
  if (!c || now - c.at >= CACHE_TTL_MS) {
    const metrics = new Set(db.getQuests(guildId, { activeOnly: true }).map(q => q.metric));
    c = { at: now, metrics };
    activeCache.set(guildId, c);
  }
  return c.metrics.has(metric);
}

function invalidate(guildId) { activeCache.delete(guildId); }

function recordMessage(message, now = Date.now()) {
  try {
    if (!message?.guild || !message.author || message.author.bot || message.webhookId) return [];
    if (typeof message.content !== 'string' || message.content.trim().length < MIN_LENGTH) return [];
    const gid = message.guild.id;
    if (!hasActiveQuests(gid, now)) return [];
    const key = `${gid}:${message.author.id}`;
    const last = lastCounted.get(key) || 0;
    if (now - last < MIN_GAP_MS) return [];
    lastCounted.set(key, now);
    if (lastCounted.size > 50_000) { for (const [k, t] of lastCounted) if (now - t > MIN_GAP_MS) lastCounted.delete(k); }
    return db.recordQuestProgress(gid, message.author.id, 'messages', 1);
  } catch (err) {
    console.error('[Quests]', err.message || err);
    return [];
  }
}

function recordVoiceMinutes(guildId, userId, minutes = 1, now = Date.now()) {
  try {
    if (!guildId || !userId || !(minutes > 0) || !hasActiveQuests(guildId, now, 'voice_minutes')) return [];
    return db.recordQuestProgress(guildId, userId, 'voice_minutes', Math.min(Math.floor(minutes), 60));
  } catch (err) {
    console.error('[Quests]', err.message || err);
    return [];
  }
}

module.exports = { recordMessage, recordVoiceMinutes, invalidate, _lastCounted: lastCounted, _activeCache: activeCache, MIN_GAP_MS, MIN_LENGTH };
