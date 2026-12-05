const { getCustomAutomodRules, recordCustomAutomodHit } = require('./database');
const { normalizeForMatch, matchesWord } = require('./automodText');
const { warnUser, timeoutUser } = require('./moderation');
const { safeRegexTest } = require('./automodRegex');
const { botT } = require('./botI18n');
const { getConfig } = require('./configResolver');
const { extractLinks, registrable } = require('./scamLinks');

const INVITE_REGEX = /(discord\.gg|discordapp\.com\/invite|discord\.com\/invite)\/\S+/i;

const recentMessages = new Map();
const floodHistory = new Map();

function checkExemption(member, rule) {
  if (!rule.exempt_role_ids || rule.exempt_role_ids.length === 0) return false;
  if (!member?.roles?.cache) return false; // عضو غير متاح (webhook/كاش): لا استثناء، بدل انهيار الفحص كله
  return member.roles.cache.some(r => rule.exempt_role_ids.includes(r.id));
}

function inScope(rule, message) {
  const mode = rule.config?.channelMode;
  if (mode !== 'include' && mode !== 'exclude') return true;
  const ids = Array.isArray(rule.config?.channelIds) ? rule.config.channelIds : [];
  const hit = ids.includes(message.channel?.id) || (message.channel?.parentId ? ids.includes(message.channel.parentId) : false);
  return mode === 'include' ? hit : !hit;
}

const strikes = new Map(); // `${guildId}:${userId}` -> [ts…]
function recordStrike(guildId, userId, windowMs, now = Date.now()) {
  const key = `${guildId}:${userId}`;
  const list = (strikes.get(key) || []).filter(ts => now - ts < windowMs);
  list.push(now);
  strikes.set(key, list);
  if (strikes.size > 5000) { for (const [k, v] of strikes) if (!v.length || now - v[v.length - 1] > windowMs) strikes.delete(k); }
  return list.length;
}
function numConfig(guildId, key, fallback) {
  const n = Number(getConfig(guildId, key));
  return Number.isFinite(n) ? n : fallback;
}

async function applyAction(message, rule, reason) {
  await message.delete().catch(() => {});
  const guildId = message.guild.id;
  let timedOut = rule.action === 'timeout';

  if (rule.action === 'warn') {
    await warnUser(message.guild, message.author, message.client.user, reason).catch(() => {});
  } else if (rule.action === 'timeout') {
    const duration = rule.timeout_ms ? `${Math.floor(rule.timeout_ms / 60000)}m` : '10m';
    await timeoutUser(message.guild, message.author, message.client.user, duration, reason).catch(() => {});
  }

  const limit = numConfig(guildId, 'AUTOMOD_STRIKE_LIMIT', 0);
  if (limit > 0) {
    const count = recordStrike(guildId, message.author.id, numConfig(guildId, 'AUTOMOD_STRIKE_WINDOW_MIN', 10) * 60000);
    if (count >= limit && !timedOut) {
      const minutes = Math.max(1, Math.min(40320, numConfig(guildId, 'AUTOMOD_STRIKE_TIMEOUT_MIN', 30)));
      const r = await timeoutUser(message.guild, message.author, message.client.user, `${minutes}m`, botT(message, 'automod.escalationReason', { count })).catch(() => null);
      if (r && r.ok !== false) { strikes.delete(`${guildId}:${message.author.id}`); timedOut = true; }
    }
  }

  message.channel.send({
    content: botT(message, 'automod.deleted', { user: message.author, reason }),
  }).then(m => setTimeout(() => m.delete().catch(() => {}), 6000)).catch(() => {});
}

function checkBannedWords(content, rule, message) {
  const words = rule.config?.words || [];
  if (words.length === 0) return null;
  const text = normalizeForMatch(content);
  const mode = rule.config?.matchMode === 'whole' ? 'whole' : 'contains';
  const matched = words.find(w => matchesWord(text, normalizeForMatch(w).trim(), mode));
  return matched ? botT(message, 'automod.reason.bannedWord', { word: matched }) : null;
}

function checkRegex(content, rule, message) {
  const pattern = rule.config?.pattern;
  return pattern && safeRegexTest(pattern, content) ? botT(message, 'automod.reason.regex') : null;
}

function checkInviteLinks(content, message) {
  return INVITE_REGEX.test(content) ? botT(message, 'automod.reason.invite') : null;
}

function checkCapsSpam(content, rule, message) {
  const threshold = rule.config?.threshold || 70; // % أحرف كبيرة
  const minLength = rule.config?.minLength || 10;
  if (content.length < minLength) return null;
  const letters = content.replace(/[^a-zA-Z]/g, '');
  if (letters.length < minLength) return null;
  const upper = letters.replace(/[^A-Z]/g, '');
  const percent = (upper.length / letters.length) * 100;
  return percent >= threshold ? botT(message, 'automod.reason.caps', { percent: Math.round(percent) }) : null;
}

function checkMentionSpam(message, rule) {
  const threshold = rule.config?.threshold || 5;
  const count = message.mentions.users.size + message.mentions.roles.size;
  return count >= threshold ? botT(message, 'automod.reason.mentions', { count }) : null;
}

const CUSTOM_EMOJI = /<a?:\w{2,32}:\d{17,20}>/g;
const UNICODE_EMOJI = /\p{Extended_Pictographic}/gu;
const ZALGO_RUN = /[\u0300-\u036F\u1AB0-\u1AFF\u1DC0-\u1DFF\u20D0-\u20FF\uFE20-\uFE2F]+/gu;

function checkEmojiSpam(content, rule, message) {
  const threshold = rule.config?.threshold || 10;
  const count = (content.match(CUSTOM_EMOJI) || []).length + (content.replace(CUSTOM_EMOJI, '').match(UNICODE_EMOJI) || []).length;
  return count >= threshold ? botT(message, 'automod.reason.emoji', { count }) : null;
}
function checkZalgo(content, rule, message) {
  const threshold = rule.config?.threshold || 4; // أطول تسلسل علامات دمج متراكبة
  const longest = Math.max(0, ...(content.match(ZALGO_RUN) || []).map(r => r.length));
  return longest >= threshold ? botT(message, 'automod.reason.zalgo') : null;
}
function checkNewlineSpam(content, rule, message) {
  const threshold = rule.config?.threshold || 15;
  const lines = (content.match(/\n/g) || []).length + 1;
  return lines >= threshold ? botT(message, 'automod.reason.newlines', { count: lines }) : null;
}
function checkLinkAllowlist(content, rule, message) {
  const allowed = (Array.isArray(rule.config?.allowedDomains) ? rule.config.allowedDomains : []).map(d => String(d).toLowerCase().trim()).filter(Boolean);
  for (const { host } of extractLinks(content)) {
    const ok = allowed.some(d => host === d || host.endsWith(`.${d}`) || registrable(host) === d);
    if (!ok) return botT(message, 'automod.reason.linkNotAllowed', { host });
  }
  return null;
}

const PRUNE_EVERY_MS = 60_000;
const HISTORY_MAX_AGE_MS = 60_000;
let lastPrune = 0;
function pruneRecentMessages(now) {
  if (now - lastPrune < PRUNE_EVERY_MS) return;
  lastPrune = now;
  for (const [key, history] of recentMessages) {
    if (!history.length || now - history[history.length - 1].ts > HISTORY_MAX_AGE_MS) recentMessages.delete(key);
  }
  for (const [key, history] of floodHistory) {
    if (!history.length || now - history[history.length - 1].ts > HISTORY_MAX_AGE_MS) floodHistory.delete(key);
  }
}

function checkRepeatedSpam(message, rule) {
  const threshold = rule.config?.threshold || 4; // عدد الرسائل المتشابهة
  const windowMs = rule.config?.windowMs || 10000; // خلال 10 ثواني

  const key = `${message.guild.id}:${message.author.id}`;
  const now = Date.now();
  let history = recentMessages.get(key) || [];
  history = history.filter(m => now - m.ts < windowMs);
  history.push({ content: message.content, ts: now });
  recentMessages.set(key, history);
  pruneRecentMessages(now);

  const similarCount = history.filter(m => m.content === message.content).length;
  return similarCount >= threshold ? botT(message, 'automod.reason.repeated', { count: similarCount }) : null;
}

const FLOOD_WINDOW_MS = 10_000;
const FLOOD_HISTORY_CAP = 100;
function checkMessageFlood(message, rule) {
  const threshold = rule.config?.threshold || 6;
  const windowMs = rule.config?.windowMs || FLOOD_WINDOW_MS;
  const key = `${message.guild.id}:${message.author.id}`;
  const now = Date.now();
  const history = (floodHistory.get(key) || []).filter(entry => now - entry.ts < windowMs);
  const last = history[history.length - 1];
  if (!(message.id !== undefined && last && last.id === message.id)) history.push({ ts: now, id: message.id });
  if (history.length > FLOOD_HISTORY_CAP) history.splice(0, history.length - FLOOD_HISTORY_CAP);
  floodHistory.set(key, history);
  pruneRecentMessages(now);
  return history.length >= threshold ? botT(message, 'automod.reason.flood', { count: history.length }) : null;
}

async function checkCustomAutomod(message) {
  if (!message.guild || message.author.bot) return false;
  if (message.member?.permissions.has('Administrator')) return false;

  const rules = getCustomAutomodRules(message.guild.id, { enabledOnly: true });
  if (rules.length === 0) return false;

  for (const rule of rules) {
    if (!inScope(rule, message)) continue;
    if (checkExemption(message.member, rule)) continue;

    let reason = null;
    switch (rule.rule_type) {
      case 'banned_words': reason = checkBannedWords(message.content, rule, message); break;
      case 'invite_links': reason = checkInviteLinks(message.content, message); break;
      case 'caps_spam': reason = checkCapsSpam(message.content, rule, message); break;
      case 'mention_spam': reason = checkMentionSpam(message, rule); break;
      case 'regex_match': reason = checkRegex(message.content, rule, message); break;
      case 'repeated_spam': reason = checkRepeatedSpam(message, rule); break;
      case 'message_flood': reason = checkMessageFlood(message, rule); break;
      case 'scam_links': reason = require('./scamLinks').evaluateScamLinks(message.content, rule.config) ? botT(message, 'automod.reason.scam') : null; break;
      case 'emoji_spam': reason = checkEmojiSpam(message.content, rule, message); break;
      case 'zalgo_text': reason = checkZalgo(message.content, rule, message); break;
      case 'newline_spam': reason = checkNewlineSpam(message.content, rule, message); break;
      case 'link_allowlist': reason = checkLinkAllowlist(message.content, rule, message); break;
    }

    if (reason) {
      try { recordCustomAutomodHit(rule.id, message.guild.id); } catch { }
      await applyAction(message, rule, reason);
      return true;
    }
  }

  return false;
}

module.exports = { checkCustomAutomod, _checks: { checkEmojiSpam, checkZalgo, checkNewlineSpam, checkLinkAllowlist, checkMessageFlood }, _floodHistory: floodHistory, _recordStrike: recordStrike, _strikes: strikes, _inScope: inScope, _recentMessages: recentMessages, _pruneRecentMessages: pruneRecentMessages };
