const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { botT } = require('./botI18n');
const {
  logModAction, addWarning, getWarnings, getActiveWarningCount,
  removeWarning, clearWarnings, getModSettings,
  createTempBan, endActiveTempBans,
} = require('./database');
const { MOD_LOG_CHANNEL_ID, MODERATION_MAX_PURGE, COLOR_ERROR, COLOR_ORANGE, COLOR_SUCCESS } = require('./config');
const { getConfig } = require('./configResolver');
const { parseDurationToMs } = require('./timeParser');
const { relayEvent } = require('./webhookRelay');
const { createModCase } = require('./database');
const { applyGuildBranding } = require('./guildBranding');

function isModerator(member) {
  if (!member) return false;
  if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
  const roleIds = getConfig(member.guild.id, 'MODERATION_ROLE_IDS') || [];
  return member.roles.cache.some(r => roleIds.includes(r.id));
}

function isBanModerator(member) {
  if (!member) return false;
  if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
  const banRoleIds = getConfig(member.guild.id, 'MODERATION_BAN_ROLE_IDS') || [];
  if (banRoleIds.length === 0) return isModerator(member);
  return member.roles.cache.some(r => banRoleIds.includes(r.id));
}

async function sendModLog(guild, embed) {
  try {
    const settings = getModSettings(guild.id);
    const channelId = settings.modLogChannelId || MOD_LOG_CHANNEL_ID;
    if (!channelId) return;
    const channel = guild.channels.cache.get(channelId);
    if (!channel) return;
    await channel.send({ embeds: [embed] }).catch(() => {});
  } catch { }
}

function baseEmbed(color, title, guildId = null) {
  const embed = new EmbedBuilder().setColor(color).setTitle(title).setTimestamp();
  return guildId ? applyGuildBranding(embed, guildId, { fallbackColor: color }) : embed;
}

const MAX_REASON_LENGTH = 900; // حقل Embed حده 1024 والوصف 4096؛ خيار السلاش يسمح بـ 6000 حرف

function clampReason(reason, guildId = null) {
  const text = String(reason ?? '').trim();
  if (!text) return botT(guildId || 'ar', 'mod.reasonUnspecified');
  return text.length > MAX_REASON_LENGTH ? `${text.slice(0, MAX_REASON_LENGTH - 1)}…` : text;
}

const AUDIT_REASON_MAX = 500;
const MIN_TEMPBAN_MS = 60_000;
const MAX_TEMPBAN_MS = 365 * 86_400_000;

function auditReason(reason, marker = '') {
  const suffix = marker ? ` ${marker}` : '';
  const room = Math.max(0, AUDIT_REASON_MAX - suffix.length);
  const text = String(reason);
  const base = text.length > room ? `${text.slice(0, Math.max(0, room - 1))}…` : text;
  return `${base}${suffix}`;
}

const tempBanMarker = (expiresAtMs) => `⏳ tempban until ${new Date(expiresAtMs).toISOString()}`;

async function checkActorHierarchy(guild, moderator, targetMember) {
  if (!targetMember) return null;
  if (moderator.id === guild.client?.user?.id) return null;
  if (targetMember.id === guild.ownerId) return botT(guild.id, 'modx.ownerProtected');
  if (moderator.id === guild.ownerId) return null;
  const actor = await guild.members.fetch(moderator.id).catch(() => null);
  if (!actor) return botT(guild.id, 'modx.cannotVerifyActor');
  if (actor.roles.highest.position <= targetMember.roles.highest.position) {
    return botT(guild.id, 'modx.hierarchy');
  }
  return null;
}


async function fetchMemberSafe(guild, userId) {
  try { return await guild.members.fetch(userId); } catch { return null; }
}

function shortenReason(text, max = 120) {
  const t = String(text ?? '');
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function formatWarningList(warnings, formatLine, maxChars, ctx = 'ar') {
  const lines = [];
  let used = 0;
  for (let i = 0; i < warnings.length; i++) {
    const line = formatLine({ ...warnings[i], reason: shortenReason(warnings[i].reason) });
    if (used + line.length + 2 > maxChars) { lines.push(botT(ctx, 'modx.moreWarnings', { n: warnings.length - i })); break; }
    lines.push(line);
    used += line.length + 2;
  }
  return lines;
}

function resolveWarnEscalation(guildId, count) {
  const at = (key) => Number(getConfig(guildId, key)) || 0;
  if (at('MODERATION_WARN_BAN_AT') > 0 && count === at('MODERATION_WARN_BAN_AT')) return 'ban';
  if (at('MODERATION_WARN_KICK_AT') > 0 && count === at('MODERATION_WARN_KICK_AT')) return 'kick';
  if (at('MODERATION_WARN_TIMEOUT_AT') > 0 && count === at('MODERATION_WARN_TIMEOUT_AT')) return 'timeout';
  return null;
}

async function runWarnEscalation(guild, target, count) {
  const botUser = guild.client?.user;
  if (!botUser) return null;
  const action = resolveWarnEscalation(guild.id, count);
  if (!action) return null;

  const reason = botT(guild.id, 'modx.escalationReason', { count });
  try {
    let result;
    if (action === 'ban') result = await banUser(guild, target, botUser, reason, 0);
    else if (action === 'kick') result = await kickUser(guild, target, botUser, reason);
    else {
      const minutes = Number(getConfig(guild.id, 'MODERATION_WARN_TIMEOUT_MINUTES')) || 60;
      result = await timeoutUser(guild, target, botUser, `${minutes}m`, reason);
    }
    if (!result.ok) {
      await notifyEscalationFailure(guild, target, action, result.error, count);
      return { action, ok: false, error: result.error };
    }
    return { action, ok: true, caseNumber: result.caseNumber };
  } catch (err) {
    console.error('[Moderation] فشل التصعيد التلقائي:', err.message);
    await notifyEscalationFailure(guild, target, action, botT(guild.id, 'modx.unexpectedError'), count).catch(() => {});
    return { action, ok: false, error: botT(guild.id, 'modx.unexpectedError') };
  }
}

async function notifyEscalationFailure(guild, target, action, error, count) {
  const embed = baseEmbed(COLOR_ORANGE, botT(guild.id, 'modx.tEscalationFailed'), guild.id).addFields(
    { name: botT(guild.id, 'modx.fMember'), value: `<@${target.id}>`, inline: true },
    { name: botT(guild.id, 'modx.fPunishment'), value: action, inline: true },
    { name: botT(guild.id, 'modx.fWarnings'), value: `**${count}**`, inline: true },
    { name: botT(guild.id, 'modx.fReason'), value: shortenReason(error, 900) },
  );
  await sendModLog(guild, embed);
}

function describeEscalation(escalation, ctx = 'ar') {
  if (!escalation) return '';
  const label = botT(ctx, `modx.l_${escalation.action}`);
  return escalation.ok
    ? `\n${botT(ctx, 'modx.escalationLine', { label, case: escalation.caseNumber })}`
    : `\n${botT(ctx, 'modx.escalationFailedLine', { label, error: escalation.error })}`;
}

async function warnUser(guild, target, moderator, reason = botT(guild.id, 'mod.reasonUnspecified')) {
  reason = clampReason(reason, guild.id);
  const targetMember = await fetchMemberSafe(guild, target.id);
  const warnDenied = await checkActorHierarchy(guild, moderator, targetMember);
  if (warnDenied) return { ok: false, error: warnDenied };

  const warnId = addWarning(guild.id, target.id, moderator.id, reason);
  const count = getActiveWarningCount(guild.id, target.id, warnExpiryDays(guild.id));
  logModAction(guild.id, target.id, moderator.id, 'warn', reason);
  const caseNumber = createModCase(guild.id, 'warn', target.id, moderator.id, reason, warnId);

  const embed = baseEmbed(COLOR_ORANGE, botT(guild.id, 'modx.tWarn'), guild.id)
    .addFields(
      { name: botT(guild.id, 'modx.fMember'), value: `<@${target.id}>`, inline: true },
      { name: botT(guild.id, 'modx.fBy'), value: `<@${moderator.id}>`, inline: true },
      { name: botT(guild.id, 'modx.fWarnCount'), value: `**${count}**`, inline: true },
      { name: botT(guild.id, 'modx.fReason'), value: reason },
    );
  await sendModLog(guild, embed);

  target.send({
    embeds: [applyGuildBranding(new EmbedBuilder()
      .setColor(COLOR_ORANGE)
      .setDescription(botT({ guildId: guild.id, user: target }, 'modx.warnDm', { guild: guild.name, reason, count })), guild.id, { fallbackColor: COLOR_ORANGE })],
  }).catch(() => {});

  relayEvent(guild.id, 'modaction', { type: 'warn', userId: target.id, moderatorId: moderator.id, reason, warningCount: count });

  const escalation = await runWarnEscalation(guild, target, count);

  return { ok: true, warnId, count, caseNumber, escalation };
}

function warnExpiryDays(guildId) {
  const days = Math.floor(Number(getConfig(guildId, 'MODERATION_WARN_EXPIRY_DAYS')));
  return Number.isFinite(days) && days > 0 ? days : 0;
}

function listWarnings(guildId, userId) {
  return getWarnings(guildId, userId, { activeOnly: true, expiryDays: warnExpiryDays(guildId) });
}

async function clearUserWarnings(guild, target, moderator) {
  const removed = clearWarnings(guild.id, target.id);
  logModAction(guild.id, target.id, moderator.id, 'warn_clear', botT(guild.id, 'modx.warnClearLog', { n: removed }));
  const embed = baseEmbed(COLOR_SUCCESS, botT(guild.id, 'modx.tWarnClear'), guild.id)
    .addFields(
      { name: botT(guild.id, 'modx.fMember'), value: `<@${target.id}>`, inline: true },
      { name: botT(guild.id, 'modx.fBy'), value: `<@${moderator.id}>`, inline: true },
      { name: botT(guild.id, 'modx.fCleared'), value: `${removed}`, inline: true },
    );
  await sendModLog(guild, embed);
  return { ok: true, removed };
}

function removeOneWarning(warningId, guildId) {
  return removeWarning(warningId, guildId);
}

async function timeoutUser(guild, target, moderator, durationInput, reason = botT(guild.id, 'mod.reasonUnspecified')) {
  reason = clampReason(reason, guild.id);
  const member = await guild.members.fetch(target.id).catch(() => null);
  if (!member) return { ok: false, error: botT(guild.id, 'modx.notInServer') };
  if (!member.moderatable) return { ok: false, error: botT(guild.id, 'modx.cannotTimeout') };
  const timeoutDenied = await checkActorHierarchy(guild, moderator, member);
  if (timeoutDenied) return { ok: false, error: timeoutDenied };

  const durationMs = parseDurationToMs(durationInput);
  if (!durationMs) return { ok: false, error: botT(guild.id, 'modx.badDuration') };
  if (durationMs > 28 * 86_400_000) return { ok: false, error: botT(guild.id, 'modx.maxTimeout') };

  await member.timeout(durationMs, auditReason(reason));
  logModAction(guild.id, target.id, moderator.id, 'timeout', reason, durationMs);
  const caseNumber = createModCase(guild.id, 'timeout', target.id, moderator.id, reason);

  const embed = baseEmbed(COLOR_ORANGE, botT(guild.id, 'modx.tTimeout'), guild.id)
    .addFields(
      { name: botT(guild.id, 'modx.fMember'), value: `<@${target.id}>`, inline: true },
      { name: botT(guild.id, 'modx.fBy'), value: `<@${moderator.id}>`, inline: true },
      { name: botT(guild.id, 'modx.fDuration'), value: durationInput, inline: true },
      { name: botT(guild.id, 'modx.fReason'), value: reason },
    );
  await sendModLog(guild, embed);
  target.send({
    embeds: [applyGuildBranding(new EmbedBuilder()
      .setDescription(botT({ guildId: guild.id, user: target }, 'modx.timeoutDm', { guild: guild.name, duration: durationInput, reason })), guild.id, { fallbackColor: COLOR_ORANGE })],
  }).catch(() => {});
  relayEvent(guild.id, 'modaction', { type: 'timeout', userId: target.id, moderatorId: moderator.id, reason, durationMs });

  return { ok: true, caseNumber };
}

async function untimeoutUser(guild, target, moderator, reason = botT(guild.id, 'mod.reasonUnspecified')) {
  reason = clampReason(reason, guild.id);
  const member = await guild.members.fetch(target.id).catch(() => null);
  if (!member) return { ok: false, error: botT(guild.id, 'modx.notInServer') };
  if (!member.moderatable) return { ok: false, error: botT(guild.id, 'modx.cannotEdit') };
  const untimeoutDenied = await checkActorHierarchy(guild, moderator, member);
  if (untimeoutDenied) return { ok: false, error: untimeoutDenied };

  await member.timeout(null, auditReason(reason));
  logModAction(guild.id, target.id, moderator.id, 'untimeout', reason);

  const embed = baseEmbed(COLOR_SUCCESS, botT(guild.id, 'modx.tUntimeout'), guild.id)
    .addFields(
      { name: botT(guild.id, 'modx.fMember'), value: `<@${target.id}>`, inline: true },
      { name: botT(guild.id, 'modx.fBy'), value: `<@${moderator.id}>`, inline: true },
      { name: botT(guild.id, 'modx.fReason'), value: reason },
    );
  await sendModLog(guild, embed);
  relayEvent(guild.id, 'modaction', { type: 'untimeout', userId: target.id, moderatorId: moderator.id, reason });

  return { ok: true };
}

async function kickUser(guild, target, moderator, reason = botT(guild.id, 'mod.reasonUnspecified')) {
  reason = clampReason(reason, guild.id);
  const member = await guild.members.fetch(target.id).catch(() => null);
  if (!member) return { ok: false, error: botT(guild.id, 'modx.notInServer') };
  if (!member.kickable) return { ok: false, error: botT(guild.id, 'modx.cannotKick') };
  const kickDenied = await checkActorHierarchy(guild, moderator, member);
  if (kickDenied) return { ok: false, error: kickDenied };

  await target.send({ embeds: [applyGuildBranding(new EmbedBuilder().setDescription(botT({ guildId: guild.id, user: target }, 'modx.kickDm', { guild: guild.name, reason })), guild.id, { fallbackColor: COLOR_ERROR })] }).catch(() => {});
  await member.kick(auditReason(reason));
  logModAction(guild.id, target.id, moderator.id, 'kick', reason);
  const caseNumber = createModCase(guild.id, 'kick', target.id, moderator.id, reason);

  const embed = baseEmbed(COLOR_ERROR, botT(guild.id, 'modx.tKick'), guild.id)
    .addFields(
      { name: botT(guild.id, 'modx.fMember'), value: `${target.tag || target.id} (<@${target.id}>)`, inline: true },
      { name: botT(guild.id, 'modx.fBy'), value: `<@${moderator.id}>`, inline: true },
      { name: botT(guild.id, 'modx.fReason'), value: reason },
    );
  await sendModLog(guild, embed);
  relayEvent(guild.id, 'modaction', { type: 'kick', userId: target.id, moderatorId: moderator.id, reason });

  return { ok: true, caseNumber };
}

async function banUser(guild, target, moderator, reason = botT(guild.id, 'mod.reasonUnspecified'), deleteMessageDays = 0, durationMs = null) {
  reason = clampReason(reason, guild.id);
  let expiresAt = null;
  if (durationMs !== null && durationMs !== undefined) {
    if (!Number.isFinite(durationMs) || durationMs < MIN_TEMPBAN_MS || durationMs > MAX_TEMPBAN_MS) {
      return { ok: false, error: botT(guild.id, 'modx.banDurationRange') };
    }
    expiresAt = Date.now() + Math.floor(durationMs);
  }
  const untilText = expiresAt ? new Date(expiresAt).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : null;
  const member = await guild.members.fetch(target.id).catch(() => null);
  if (member && !member.bannable) return { ok: false, error: botT(guild.id, 'modx.cannotBan') };
  const banDenied = await checkActorHierarchy(guild, moderator, member);
  if (banDenied) return { ok: false, error: banDenied };

  if (member) {
    await target.send({ embeds: [applyGuildBranding(new EmbedBuilder().setDescription(botT({ guildId: guild.id, user: target }, untilText ? 'modx.banDmUntil' : 'modx.banDm', { guild: guild.name, until: untilText, reason })), guild.id, { fallbackColor: COLOR_ERROR })] }).catch(() => {});
  }

  await guild.bans.create(target.id, {
    deleteMessageSeconds: Math.min(7, Math.max(0, deleteMessageDays)) * 86400,
    reason: auditReason(reason, expiresAt ? tempBanMarker(expiresAt) : ''),
  });
  endActiveTempBans(guild.id, target.id, 'superseded');
  let tempBanRecorded = true;
  if (expiresAt) {
    try { createTempBan(guild.id, target.id, expiresAt, moderator.id, reason); } catch (err) {
      tempBanRecorded = false;
      console.error('[Moderation] فشل تسجيل الحظر المؤقت:', err.message);
    }
  }
  const caseReason = expiresAt ? clampReason(botT(guild.id, 'modx.banCaseReason', { until: untilText, reason }), guild.id) : reason;
  logModAction(guild.id, target.id, moderator.id, 'ban', caseReason);
  const caseNumber = createModCase(guild.id, 'ban', target.id, moderator.id, caseReason);

  const embed = baseEmbed(COLOR_ERROR, botT(guild.id, 'modx.tBan'), guild.id)
    .addFields(
      { name: botT(guild.id, 'modx.fMember'), value: `${target.tag || target.id} (<@${target.id}>)`, inline: true },
      { name: botT(guild.id, 'modx.fBy'), value: `<@${moderator.id}>`, inline: true },
      ...(untilText ? [{ name: botT(guild.id, 'modx.fEnds'), value: untilText, inline: true }] : []),
      { name: botT(guild.id, 'modx.fReason'), value: reason },
    );
  await sendModLog(guild, embed);
  relayEvent(guild.id, 'modaction', { type: 'ban', userId: target.id, moderatorId: moderator.id, reason, ...(expiresAt ? { expiresAt } : {}) });

  return { ok: true, caseNumber, expiresAt, tempBanRecorded };
}

async function unbanUser(guild, userId, moderator, reason = botT(guild.id, 'mod.reasonUnspecified')) {
  reason = clampReason(reason, guild.id);
  const bans = await guild.bans.fetch().catch(() => null);
  if (!bans || !bans.has(userId)) return { ok: false, error: botT(guild.id, 'modx.notBanned') };

  await guild.bans.remove(userId, auditReason(reason));
  endActiveTempBans(guild.id, userId, 'revoked');
  logModAction(guild.id, userId, moderator.id, 'unban', reason);
  const caseNumber = createModCase(guild.id, 'unban', userId, moderator.id, reason);

  const embed = baseEmbed(COLOR_SUCCESS, botT(guild.id, 'modx.tUnban'), guild.id)
    .addFields(
      { name: botT(guild.id, 'modx.fAccount'), value: `<@${userId}>`, inline: true },
      { name: botT(guild.id, 'modx.fBy'), value: `<@${moderator.id}>`, inline: true },
      { name: botT(guild.id, 'modx.fReason'), value: reason },
    );
  await sendModLog(guild, embed);
  relayEvent(guild.id, 'modaction', { type: 'unban', userId, moderatorId: moderator.id, reason });

  return { ok: true, caseNumber };
}

async function purgeMessages(channel, moderator, amount, targetUser = null) {
  const safeAmount = Math.min(MODERATION_MAX_PURGE, Math.max(1, parseInt(amount, 10) || 0));
  if (!safeAmount) return { ok: false, error: botT(channel.guild.id, 'modx.purgeRange', { max: MODERATION_MAX_PURGE }) };

  const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => null);
  if (!fetched) return { ok: false, error: botT(channel.guild.id, 'modx.purgeFetchFail') };

  let toDelete = [...fetched.values()];
  if (targetUser) toDelete = toDelete.filter(m => m.author.id === targetUser.id);
  toDelete = toDelete.slice(0, safeAmount);

  if (toDelete.length === 0) return { ok: false, error: botT(channel.guild.id, 'modx.purgeNothing') };

  const deleted = await channel.bulkDelete(toDelete, true).catch(() => null);
  const deletedCount = deleted ? deleted.size : 0;

  logModAction(channel.guild.id, targetUser?.id || null, moderator.id, 'purge', botT(channel.guild.id, 'modx.purgeLog', { n: deletedCount, channel: channel.name }), null, { channelId: channel.id, count: deletedCount });

  const embed = baseEmbed(COLOR_SUCCESS, botT(channel.guild.id, 'modx.tPurge'), channel.guild.id)
    .addFields(
      { name: botT(channel.guild.id, 'modx.fChannel'), value: `<#${channel.id}>`, inline: true },
      { name: botT(channel.guild.id, 'modx.fBy'), value: `<@${moderator.id}>`, inline: true },
      { name: botT(channel.guild.id, 'modx.fDeletedCount'), value: `${deletedCount}`, inline: true },
    );
  if (targetUser) embed.addFields({ name: botT(channel.guild.id, 'modx.fTargetOnly'), value: `<@${targetUser.id}>` });
  await sendModLog(channel.guild, embed);
  relayEvent(channel.guild.id, 'modaction', { type: 'purge', moderatorId: moderator.id, channelId: channel.id, count: deletedCount });

  return { ok: true, deletedCount };
}

module.exports = {
  isModerator, isBanModerator, sendModLog, clampReason, checkActorHierarchy, MAX_REASON_LENGTH,
  resolveWarnEscalation, describeEscalation, formatWarningList, warnExpiryDays,
  auditReason, tempBanMarker, MIN_TEMPBAN_MS, MAX_TEMPBAN_MS,
  warnUser, listWarnings, clearUserWarnings, removeOneWarning,
  timeoutUser, untimeoutUser,
  kickUser, banUser, unbanUser,
  purgeMessages,
};
