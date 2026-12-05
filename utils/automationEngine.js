'use strict';
const db = require('./database');

const TRIGGERS = [
  'member_join', 'member_leave', 'message_keyword',
  'role_added', 'role_removed', 'voice_join', 'voice_leave', 'level_role_earned', 'ticket_opened', 'ticket_closed', 'giveaway_ended',
];
const ROLE_TRIGGERS = ['role_added', 'role_removed'];
const VOICE_TRIGGERS = ['voice_join', 'voice_leave'];
const HIGH_FREQUENCY = ['message_keyword', 'role_added', 'role_removed', 'voice_join', 'voice_leave'];
const ACTIONS = ['add_role', 'remove_role', 'send_channel_message', 'send_dm'];
// member_leave: العضو خرج فلا رتب ولا DM
const ACTIONS_BY_TRIGGER = {
  member_join: ACTIONS,
  message_keyword: ACTIONS,
  member_leave: ['send_channel_message'],
  role_added: ACTIONS, role_removed: ACTIONS, voice_join: ACTIONS, voice_leave: ACTIONS,
  level_role_earned: ACTIONS, ticket_opened: ACTIONS, ticket_closed: ACTIONS, giveaway_ended: ACTIONS,
};
const MAX_CHAIN_DEPTH = 2;
const MAX_RUNS_PER_RULE_HOUR = 120;        // سقف تشغيل القاعدة بالساعة
const MAX_RUNS_PER_GUILD_HOUR = 600;       // سقف كل قواعد السيرفر بالساعة
const AUTO_DISABLE_AFTER_FAILURES = 10;
const SELF_CAUSED_TTL_MS = 60_000;
const MAX_ACTIONS = 3;
const MAX_ACTIVE_RULES = 25;
const MAX_TOTAL_RULES = 100;
const MAX_TEXT = 1500;
const MIN_KEYWORD_COOLDOWN = 5;
const MAX_COOLDOWN = 86400;
const MAX_DELAY_SECONDS = 7 * 24 * 3600; // أسبوع
const DELAYED_EXPIRE_MS = 24 * 3600 * 1000;
const SNOWFLAKE = /^\d{17,20}$/;

const DANGEROUS_BITS = [0x8n, 0x2n, 0x4n, 0x10n, 0x20n, 0x20000n, 0x10000000n, 0x20000000n, 0x10000000000n];
function hasDangerousPermissions(permissions) {
  let bits;
  try { bits = BigInt(String(permissions ?? '0')); } catch { return true; } // لا نفهمها = نعاملها خطرة
  return DANGEROUS_BITS.some(b => (bits & b) === b);
}

function validateRuleInput(input) {
  const name = String(input.name || '').trim();
  if (!name || name.length > 60) return { error: 'invalidName' };
  const trigger_type = String(input.trigger_type || '');
  if (!TRIGGERS.includes(trigger_type)) return { error: 'invalidTrigger' };

  const trigger_config = {};
  if (trigger_type === 'message_keyword') {
    const keyword = String(input.keyword || '').trim().toLowerCase();
    if (keyword.length < 2 || keyword.length > 50) return { error: 'invalidKeyword' };
    trigger_config.keyword = keyword;
    trigger_config.matchMode = input.match_mode === 'whole' ? 'whole' : 'contains';
    const ch = String(input.channel_id || '').trim();
    if (ch) { if (!SNOWFLAKE.test(ch)) return { error: 'invalidChannel' }; trigger_config.channelId = ch; }
  }

  const trRole = String(input.trigger_role || '').trim();
  if (ROLE_TRIGGERS.includes(trigger_type)) {
    if (!SNOWFLAKE.test(trRole)) return { error: 'invalidRole' };   // الرتبة المراقَبة إلزامية
    trigger_config.roleId = trRole;
  }
  if (trigger_type === 'level_role_earned' && trRole) {
    if (!SNOWFLAKE.test(trRole)) return { error: 'invalidRole' };
    trigger_config.roleId = trRole;
  }
  if (VOICE_TRIGGERS.includes(trigger_type)) {
    const ch = String(input.channel_id || '').trim();
    if (ch) { if (!SNOWFLAKE.test(ch)) return { error: 'invalidChannel' }; trigger_config.channelId = ch; }
  }

  let cooldown = parseInt(input.cooldown_seconds, 10);
  if (!Number.isFinite(cooldown)) cooldown = HIGH_FREQUENCY.includes(trigger_type) ? 60 : 0;
  if (cooldown < 0 || cooldown > MAX_COOLDOWN) return { error: 'invalidCooldown' };
  if (HIGH_FREQUENCY.includes(trigger_type) && cooldown < MIN_KEYWORD_COOLDOWN) return { error: 'cooldownTooLow' };

  const rawActions = Array.isArray(input.actions) ? input.actions : [];
  const actions = [];
  for (const a of rawActions) {
    if (!a || !a.type) continue; // صف فارغ بالنموذج
    if (!ACTIONS_BY_TRIGGER[trigger_type].includes(a.type)) return { error: 'invalidAction' };
    const delayRaw = String(a.delay_seconds ?? '').trim();
    let delaySeconds = 0;
    if (delayRaw !== '') {
      if (!/^\d{1,7}$/.test(delayRaw)) return { error: 'invalidDelay' };
      delaySeconds = Number(delayRaw);
      if (delaySeconds > MAX_DELAY_SECONDS || (delaySeconds > 0 && trigger_type === 'member_leave')) return { error: 'invalidDelay' };
    }
    const withDelay = (o) => (delaySeconds > 0 ? { ...o, delaySeconds } : o);
    if (a.type === 'add_role' || a.type === 'remove_role') {
      const roleId = String(a.role_id || '').trim();
      if (!SNOWFLAKE.test(roleId)) return { error: 'invalidRole' };
      actions.push(withDelay({ type: a.type, roleId }));
    } else {
      const text = String(a.text || '').trim();
      if (!text || text.length > MAX_TEXT) return { error: 'invalidText' };
      if (a.type === 'send_channel_message') {
        const channelId = String(a.channel_id || '').trim();
        if (!SNOWFLAKE.test(channelId)) return { error: 'invalidChannel' };
        actions.push(withDelay({ type: a.type, channelId, text }));
      } else {
        actions.push(withDelay({ type: a.type, text }));
      }
    }
  }
  if (actions.length === 0 || actions.length > MAX_ACTIONS) return { error: 'invalidActionCount' };
  return { value: { name, trigger_type, trigger_config, actions, cooldown_seconds: cooldown } };
}

function renderText(text, member) {
  return String(text)
    .replace(/\{user\}/g, `<@${member.id}>`)
    .replace(/\{username\}/g, member.user?.username ?? member.displayName ?? 'member')
    .replace(/\{server\}/g, member.guild?.name ?? '')
    .replace(/\{membercount\}/g, String(member.guild?.memberCount ?? ''))
    .slice(0, 2000);
}

function matchesKeyword(config, content, channelId) {
  if (config.channelId && config.channelId !== channelId) return false;
  const text = String(content || '').toLowerCase();
  const kw = String(config.keyword || '');
  if (!kw) return false;
  if (config.matchMode === 'whole') {
    const esc = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^\\p{L}\\p{N}_])${esc}($|[^\\p{L}\\p{N}_])`, 'u').test(text);
  }
  return text.includes(kw);
}

function checkRoleUsable(guild, roleId) {
  const role = guild.roles.cache.get(roleId);
  if (!role) return 'role_missing';
  if (role.id === guild.id) return 'role_everyone';
  if (role.managed) return 'role_managed';
  if (hasDangerousPermissions(role.permissions?.bitfield ?? role.permissions)) return 'role_dangerous';
  const me = guild.members.me;
  if (!me || role.position >= me.roles.highest.position) return 'role_above_bot';
  return null;
}

const selfCaused = new Map();
const scKey = (g, u, r, kind) => `${g}:${u}:${r}:${kind}`;
function markSelfCaused(guildId, userId, roleId, kind, depth, now = Date.now()) {
  if (selfCaused.size > 5000) for (const [k, v] of selfCaused) if (now - v.at > SELF_CAUSED_TTL_MS) selfCaused.delete(k);
  selfCaused.set(scKey(guildId, userId, roleId, kind), { depth, at: now });
}
function consumeSelfCaused(guildId, userId, roleId, kind, now = Date.now()) {
  const k = scKey(guildId, userId, roleId, kind);
  const v = selfCaused.get(k);
  if (!v) return 0;
  selfCaused.delete(k);
  return now - v.at <= SELF_CAUSED_TTL_MS ? v.depth : 0;
}

async function runAction(action, guild, member, depth = 0) {
  if (action.type === 'add_role' || action.type === 'remove_role') {
    const bad = checkRoleUsable(guild, action.roleId);
    if (bad) throw new Error(bad);
    const kind = action.type === 'add_role' ? 'added' : 'removed';
    markSelfCaused(guild.id, member.id, action.roleId, kind, depth + 1); // قبل النداء: حدث ديسكورد قد يصل قبل عودة الـawait
    try {
      if (action.type === 'add_role') await member.roles.add(action.roleId, 'Lyrix automation');
      else await member.roles.remove(action.roleId, 'Lyrix automation');
    } catch (err) { selfCaused.delete(scKey(guild.id, member.id, action.roleId, kind)); throw err; }
    return;
  }
  const text = renderText(action.text, member);
  const allowedMentions = { parse: [], users: [member.id] }; // لا @everyone/@here/رتب إطلاقاً
  if (action.type === 'send_channel_message') {
    const channel = guild.channels.cache.get(action.channelId); // كاش هذا السيرفر فقط
    if (!channel || !channel.isTextBased?.()) throw new Error('channel_missing');
    await channel.send({ content: text, allowedMentions });
    return;
  }
  if (action.type === 'send_dm') {
    await member.send({ content: text, allowedMentions });
    return;
  }
  throw new Error('unknown_action');
}

const KEYWORD_CACHE_TTL_MS = 10_000;
const keywordCache = new Map(); // guildId -> { at, rules }
const CACHED_TRIGGERS = new Set(HIGH_FREQUENCY);
function getRules(guildId, triggerType, now = Date.now()) {
  if (!CACHED_TRIGGERS.has(triggerType)) return db.getActiveAutomationRules(guildId, triggerType);
  const key = `${guildId}:${triggerType}`;
  const hit = keywordCache.get(key);
  if (hit && now - hit.at < KEYWORD_CACHE_TTL_MS) return hit.rules;
  const rules = db.getActiveAutomationRules(guildId, triggerType);
  keywordCache.set(key, { at: now, rules });
  return rules;
}

/** مطابقة مرشّحات المشغّل (غير الكلمات المفتاحية): رتبة/قناة. */
function matchesTriggerConfig(triggerType, config, ctx) {
  if (ROLE_TRIGGERS.includes(triggerType)) return !!config.roleId && config.roleId === ctx.roleId;
  if (VOICE_TRIGGERS.includes(triggerType)) return !config.channelId || config.channelId === ctx.channelId;
  if (triggerType === 'level_role_earned') return !config.roleId || config.roleId === ctx.roleId;
  return true;
}

function findRuleCycle(rules, candidate) {
  const all = [...rules.filter(r => r.active !== false && r.id !== candidate.id), { ...candidate, id: 0 }];
  const key = (r) => (ROLE_TRIGGERS.includes(r.trigger_type) && r.trigger_config?.roleId ? `${r.trigger_type}:${r.trigger_config.roleId}` : null);
  const produced = (r) => (r.actions || []).filter(a => a.type === 'add_role' || a.type === 'remove_role')
    .map(a => `${a.type === 'add_role' ? 'role_added' : 'role_removed'}:${a.roleId}`);
  const byKey = new Map();
  for (const r of all) { const k = key(r); if (k) { if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(r); } }
  const edges = (r) => produced(r).flatMap(k => byKey.get(k) || []);
  const start = all[all.length - 1];
  const path = [];
  const onPath = new Set();
  const done = new Set();
  function dfs(node) {
    if (onPath.has(node.id)) { path.push(node.id); return true; }
    if (done.has(node.id)) return false;
    onPath.add(node.id); path.push(node.id);
    for (const nx of edges(node)) { if (dfs(nx)) return true; }
    onPath.delete(node.id); path.pop(); done.add(node.id);
    return false;
  }
  return dfs(start) ? path.slice() : null;
}
function clearRuleCache() { keywordCache.clear(); selfCaused.clear(); }

async function fireTrigger(guild, member, triggerType, ctx = {}) {
  try {
    if (!guild || !member || member.user?.bot) return 0;
    const depth = Number(ctx.depth) || 0;
    if (depth > MAX_CHAIN_DEPTH) return 0;
    const rules = getRules(guild.id, triggerType);
    let fired = 0;
    for (const rule of rules) {
      try {
        if (triggerType === 'message_keyword' && !matchesKeyword(rule.trigger_config, ctx.content, ctx.channelId)) continue;
        if (!matchesTriggerConfig(triggerType, rule.trigger_config, ctx)) continue;
        // حجز ذرّي قبل أي أثر جانبي
        if (!db.claimAutomationCooldown(rule.id, member.id, rule.cooldown_seconds * 1000)) continue;
        const budget = db.claimAutomationBudget(guild.id, rule.id, MAX_RUNS_PER_RULE_HOUR, MAX_RUNS_PER_GUILD_HOUR);
        if (budget !== 'ok') {
          if (db.claimAutomationCooldown(rule.id, '__throttle__', 10 * 60 * 1000)) db.recordAutomationRun(rule.id, guild.id, member.id, 'throttled', budget);
          continue;
        }
        fired++;
        const failures = [];
        let queued = 0;
        for (const action of rule.actions) {
          try {
            if (action.delaySeconds > 0) {
              const id = db.enqueueAutomationDelayed(guild.id, rule.id, member.id, action, Date.now() + action.delaySeconds * 1000);
              if (id === null) throw new Error('queue_full');
              queued++;
            } else await runAction(action, guild, member, depth);
          } catch (err) { failures.push(`${action.type}:${err.message}`); }
        }
        const status = failures.length === 0 ? 'ok' : (failures.length === rule.actions.length ? 'failed' : 'partial');
        const detail = [failures.join('; '), queued ? `queued:${queued}` : ''].filter(Boolean).join('; ');
        db.recordAutomationRun(rule.id, guild.id, member.id, status, detail);
        if (status === 'failed' && db.lastAutomationRunsAllFailed(guild.id, rule.id, AUTO_DISABLE_AFTER_FAILURES)) {
          db.setAutomationRuleActive(guild.id, rule.id, false);
          clearRuleCache();
          try { db.addNotification(guild.id, null, `Automation disabled: ${String(rule.name).slice(0, 60)}`, `Rule #${rule.id} failed ${AUTO_DISABLE_AFTER_FAILURES} times in a row and was turned off. Last error: ${detail.slice(0, 200)}`, 'error'); } catch { /* الإشعار best-effort */ }
        }
      } catch (err) {
        console.error(`[Automation] قاعدة ${rule.id}:`, err.message);
      }
    }
    return fired;
  } catch (err) {
    console.error('[Automation]', err.message);
    return 0;
  }
}

async function processDueDelayed(client, now = Date.now(), limit = 50) {
  const out = { done: 0, failed: 0, cancelled: 0, expired: 0 };
  try {
    db.recoverStaleAutomationDelayed(now);
    for (const row of db.claimDueAutomationDelayed(now, limit)) {
      try {
        const guild = client.guilds.cache.get(row.guild_id);
        if (!guild) {
          if (now - row.run_at_ms > DELAYED_EXPIRE_MS) { db.finishAutomationDelayed(row.id, 'expired', 'guild_unavailable'); out.expired++; }
          else db.releaseAutomationDelayed(row.id);
          continue;
        }
        if (now - row.run_at_ms > DELAYED_EXPIRE_MS) { db.finishAutomationDelayed(row.id, 'expired', 'late'); out.expired++; continue; }
        const rule = db.getAutomationRule(row.guild_id, row.rule_id);
        if (!rule || !rule.active) { db.finishAutomationDelayed(row.id, 'cancelled', 'rule_inactive'); out.cancelled++; continue; }
        let action; try { action = JSON.parse(row.action); } catch { action = null; }
        if (!action || !ACTIONS.includes(action.type)) { db.finishAutomationDelayed(row.id, 'failed', 'bad_action'); out.failed++; continue; }
        const member = await guild.members.fetch(row.user_id).catch(() => null);
        if (!member) { db.finishAutomationDelayed(row.id, 'failed', 'member_left'); out.failed++; continue; }
        await runAction(action, guild, member);
        db.finishAutomationDelayed(row.id, 'done', null); out.done++;
      } catch (err) {
        db.finishAutomationDelayed(row.id, 'failed', err.message); out.failed++;
      }
    }
  } catch (err) { console.error('[Automation:delayed]', err.message); }
  return out;
}

module.exports = {
  MAX_CHAIN_DEPTH, MAX_RUNS_PER_RULE_HOUR, MAX_RUNS_PER_GUILD_HOUR, AUTO_DISABLE_AFTER_FAILURES, ROLE_TRIGGERS, VOICE_TRIGGERS, HIGH_FREQUENCY,
  markSelfCaused, consumeSelfCaused, findRuleCycle, matchesTriggerConfig,
  MAX_DELAY_SECONDS, DELAYED_EXPIRE_MS, processDueDelayed,
  TRIGGERS, ACTIONS, ACTIONS_BY_TRIGGER, MAX_ACTIONS, MAX_ACTIVE_RULES, MAX_TOTAL_RULES, MAX_TEXT, SNOWFLAKE,
  clearRuleCache, KEYWORD_CACHE_TTL_MS, hasDangerousPermissions, validateRuleInput, renderText, matchesKeyword, checkRoleUsable, fireTrigger,
};
