const { getModSettings, getCommandSettings, getCommandAliasMap } = require('./database');
const { botT } = require('./botI18n');
const { parseDurationToMs } = require('./timeParser');
const {
  isModerator, isBanModerator,
  warnUser, listWarnings, clearUserWarnings,
  timeoutUser, untimeoutUser, kickUser, banUser, unbanUser, purgeMessages,
  clampReason, describeEscalation, formatWarningList,
} = require('./moderation');

const TEXT_CMD_PREFIX_KEY = (name) => `text_${name}`;

function isTextCommandEnabled(name, guildId) {
  const s = getCommandSettings(TEXT_CMD_PREFIX_KEY(name), guildId);
  return !!s.enabled;
}

function checkChannelAndRole(name, message) {
  const s = getCommandSettings(TEXT_CMD_PREFIX_KEY(name), message.guild.id);
  if (s.allowed_channel_ids.length > 0 && !s.allowed_channel_ids.includes(message.channel.id)) return false;
  if (
    s.allowed_role_ids.length > 0 &&
    !message.member.roles.cache.some(r => s.allowed_role_ids.includes(r.id)) &&
    !message.member.permissions.has('Administrator')
  ) return false;
  return true;
}

async function resolveTargetUser(message, arg) {
  if (!arg) return null;
  const mentionMatch = arg.match(/^<@!?(\d+)>$/);
  const id = mentionMatch ? mentionMatch[1] : (/^\d{15,25}$/.test(arg) ? arg : null);
  if (!id) return null;
  return message.client.users.fetch(id).catch(() => null);
}

async function reply(message, content) {
  return message.reply({ content, allowedMentions: { repliedUser: false } }).catch(() => {});
}

async function cmdWarn(message, args) {
  if (!isModerator(message.member)) return reply(message, botT(message, 'txc.noPermission'));
  const target = await resolveTargetUser(message, args[0]);
  if (!target) return reply(message, botT(message, 'txc.usageWarn'));
  if (target.bot || target.id === message.author.id) return reply(message, botT(message, 'txc.cannotWarnAccount'));
  const reason = args.slice(1).join(' ') || botT(message, 'mod.reasonUnspecified');
  const result = await warnUser(message.guild, target, message.author, reason);
  if (!result.ok) return reply(message, result.error);
  return reply(message, `⚠️ ${botT(message, 'mod.warned', { case: result.caseNumber, user: target, count: result.count })}\n${botT(message, 'mod.reasonLine', { reason: clampReason(reason, message.guildId) })}${describeEscalation(result.escalation, message)}`);
}

async function cmdWarnings(message, args) {
  if (!isModerator(message.member)) return reply(message, botT(message, 'txc.noPermission'));
  const target = await resolveTargetUser(message, args[0]);
  if (!target) return reply(message, botT(message, 'txc.usageWarnings'));
  const warnings = listWarnings(message.guild.id, target.id);
  if (warnings.length === 0) return reply(message, `✅ ${botT(message, 'txc.noActiveWarnings', { user: target })}`);
  const lines = formatWarningList(warnings, w => `**#${w.id}** — ${w.reason} (${botT(message, 'txc.byUser', { user: `<@${w.moderator_id}>` })})`, 1800, message).join('\n');
  return reply(message, `⚠️ ${botT(message, 'txc.warningsOf', { user: target })}\n${lines}`);
}

async function cmdClearWarnings(message, args) {
  if (!isModerator(message.member)) return reply(message, botT(message, 'txc.noPermission'));
  const target = await resolveTargetUser(message, args[0]);
  if (!target) return reply(message, botT(message, 'txc.usageClearWarnings'));
  const result = await clearUserWarnings(message.guild, target, message.author);
  return reply(message, `🧹 ${botT(message, 'mod.warningsCleared', { count: result.removed, user: target })}`);
}

async function cmdTimeout(message, args) {
  if (!isModerator(message.member)) return reply(message, botT(message, 'txc.noPermission'));
  const target = await resolveTargetUser(message, args[0]);
  const duration = args[1];
  if (!target || !duration) return reply(message, botT(message, 'txc.usageTimeout'));
  const reason = args.slice(2).join(' ') || botT(message, 'mod.reasonUnspecified');
  const result = await timeoutUser(message.guild, target, message.author, duration, reason);
  return reply(message, result.ok ? `⏱️ ${botT(message, 'mod.timedOut', { case: result.caseNumber, user: target, duration })}\n${botT(message, 'mod.reasonLine', { reason: clampReason(reason, message.guildId) })}` : result.error);
}

async function cmdUntimeout(message, args) {
  if (!isModerator(message.member)) return reply(message, botT(message, 'txc.noPermission'));
  const target = await resolveTargetUser(message, args[0]);
  if (!target) return reply(message, botT(message, 'txc.usageUntimeout'));
  const reason = args.slice(1).join(' ') || botT(message, 'mod.reasonUnspecified');
  const result = await untimeoutUser(message.guild, target, message.author, reason);
  return reply(message, result.ok ? `✅ ${botT(message, 'mod.untimedOut', { user: target })}` : result.error);
}

async function cmdKick(message, args) {
  if (!isModerator(message.member)) return reply(message, botT(message, 'txc.noPermission'));
  const target = await resolveTargetUser(message, args[0]);
  if (!target) return reply(message, botT(message, 'txc.usageKick'));
  if (target.id === message.author.id) return reply(message, botT(message, 'mod.cannotKickSelf'));
  const reason = args.slice(1).join(' ') || botT(message, 'mod.reasonUnspecified');
  const result = await kickUser(message.guild, target, message.author, reason);
  return reply(message, result.ok ? `👢 ${botT(message, 'mod.kicked', { case: result.caseNumber, user: target.tag })}\n${botT(message, 'mod.reasonLine', { reason: clampReason(reason, message.guildId) })}` : result.error);
}

async function cmdBan(message, args) {
  if (!isBanModerator(message.member)) return reply(message, botT(message, 'txc.noPermission'));
  const target = await resolveTargetUser(message, args[0]);
  if (!target) return reply(message, botT(message, 'txc.usageBan'));
  if (target.id === message.author.id) return reply(message, botT(message, 'mod.cannotBanSelf'));
  const reason = args.slice(1).join(' ') || botT(message, 'mod.reasonUnspecified');
  const result = await banUser(message.guild, target, message.author, reason, 0);
  return reply(message, result.ok ? `🔨 ${botT(message, 'mod.banned', { case: result.caseNumber, user: target.tag })}\n${botT(message, 'mod.reasonLine', { reason: clampReason(reason, message.guildId) })}` : result.error);
}

async function cmdTempBan(message, args) {
  if (!isBanModerator(message.member)) return reply(message, botT(message, 'txc.noPermission'));
  const target = await resolveTargetUser(message, args[0]);
  const durationMs = parseDurationToMs(args[1] || '');
  if (!target || !durationMs) return reply(message, botT(message, 'txc.usageTempBan'));
  if (target.id === message.author.id) return reply(message, botT(message, 'mod.cannotBanSelf'));
  const reason = args.slice(2).join(' ') || botT(message, 'mod.reasonUnspecified');
  const result = await banUser(message.guild, target, message.author, reason, 0, durationMs);
  if (!result.ok) return reply(message, result.error);
  const warn = result.tempBanRecorded ? '' : `\n${botT(message, 'mod.tempBanNotRecorded')}`;
  return reply(message, `🔨 ${botT(message, 'txc.tempBanned', { case: result.caseNumber, user: target.tag })}\n${botT(message, 'txc.tempBanLine', { when: `<t:${Math.floor(result.expiresAt / 1000)}:R>` })}\n${botT(message, 'mod.reasonLine', { reason: clampReason(reason, message.guildId) })}${warn}`);
}

async function cmdUnban(message, args) {
  if (!isBanModerator(message.member)) return reply(message, botT(message, 'txc.noPermission'));
  const userId = (args[0] || '').trim();
  if (!/^\d{15,25}$/.test(userId)) return reply(message, botT(message, 'txc.usageUnban'));
  const reason = args.slice(1).join(' ') || botT(message, 'mod.reasonUnspecified');
  const result = await unbanUser(message.guild, userId, message.author, reason);
  return reply(message, result.ok ? `✅ ${botT(message, 'mod.unbanned', { case: result.caseNumber, user: `<@${userId}>` })}` : result.error);
}

async function cmdPurge(message, args) {
  if (!isModerator(message.member)) return reply(message, botT(message, 'txc.noPermission'));
  const amount = parseInt(args[0], 10);
  if (!amount) return reply(message, botT(message, 'txc.usagePurge'));
  const target = await resolveTargetUser(message, args[1]);
  await message.delete().catch(() => {}); // احذف رسالة الأمر نفسها أولاً
  const result = await purgeMessages(message.channel, message.author, amount, target);
  const notice = await message.channel.send(result.ok ? `🧹 ${botT(message, 'mod.purged', { count: result.deletedCount })}` : result.error).catch(() => null);
  if (notice) setTimeout(() => notice.delete().catch(() => {}), 5000);
}

const COMMANDS = {
  warn: cmdWarn,
  warnings: cmdWarnings,
  clearwarnings: cmdClearWarnings,
  timeout: cmdTimeout,
  mute: cmdTimeout, // اسم بديل شائع
  untimeout: cmdUntimeout,
  unmute: cmdUntimeout,
  kick: cmdKick,
  ban: cmdBan,
  tempban: cmdTempBan,
  unban: cmdUnban,
  purge: cmdPurge,
  clear: cmdPurge, // اسم بديل شائع
};

async function maybeHandleTextCommand(message) {
  if (!message.guild || message.author.bot) return false;

  const modSettings = getModSettings(message.guild.id);
  if (!modSettings.textCommandsEnabled) return false;

  const prefix = modSettings.textCommandPrefix || '!';
  const rawArgs = message.content.trim().split(/\s+/);
  const firstWord = rawArgs[0];

  let cmdName = null;
  let args = [];

  if (message.content.startsWith(prefix)) {
    const afterPrefix = message.content.slice(prefix.length).trim().split(/\s+/);
    const name = afterPrefix.shift()?.toLowerCase();
    if (name && COMMANDS[name]) {
      cmdName = name;
      args = afterPrefix;
    }
  } else {
    const aliasMap = getCommandAliasMap(message.guild.id); // { aliasWord: commandKey }
    const matchedKey = aliasMap[firstWord?.toLowerCase()];
    if (matchedKey && COMMANDS[matchedKey]) {
      cmdName = matchedKey;
      args = rawArgs.slice(1);
    }
  }

  if (!cmdName) return false;

  const settingsKey = { mute: 'timeout', unmute: 'untimeout', clear: 'purge' }[cmdName] || cmdName;
  if (!isTextCommandEnabled(settingsKey, message.guild.id)) return false;
  if (!checkChannelAndRole(settingsKey, message)) return false;

  try {
    await COMMANDS[cmdName](message, args);
  } catch (err) {
    console.error(`[TextCommand:${cmdName}]`, err);
    reply(message, botT(message, 'txc.genericError'));
  }
  return true;
}

module.exports = { maybeHandleTextCommand, TEXT_COMMAND_NAMES: Object.keys(COMMANDS) };
