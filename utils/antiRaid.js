const { EmbedBuilder } = require('discord.js');
const { getAntiRaidSettings, logRaidIncident } = require('./database');
const { sendModLog } = require('./moderation');
const { COLOR_ERROR } = require('./config');
const { applyGuildBranding } = require('./guildBranding');

const joinTimestamps = new Map();
// قفل مؤقت لمنع تكرار التفعيل لنفس الغارة كل عضو ينضم
const activeLockdowns = new Map(); // guildId -> expiresAtTimestamp

async function checkRaid(member) {
  const settings = getAntiRaidSettings(member.guild.id);
  if (!settings.enabled) return false;

  const guildId = member.guild.id;
  const now = Date.now();

  const lockdownExpiry = activeLockdowns.get(guildId);
  if (lockdownExpiry && now < lockdownExpiry) {
    await handleMemberDuringLockdown(member, settings);
    return true;
  }

  // سجّل وقت الانضمام
  let timestamps = joinTimestamps.get(guildId) || [];
  timestamps = timestamps.filter(ts => now - ts < settings.windowSeconds * 1000);
  timestamps.push(now);
  joinTimestamps.set(guildId, timestamps);

  if (timestamps.length >= settings.joinThreshold) {
    joinTimestamps.set(guildId, []); // ريست بعد التفعيل
    await triggerRaidResponse(member.guild, timestamps.length, settings);
    return true;
  }

  return false;
}

async function handleMemberDuringLockdown(member, settings) {
  if (settings.action === 'kick_new') {
    const accountAgeHours = (Date.now() - member.user.createdTimestamp) / 3_600_000;
    if (accountAgeHours < (settings.minAccountAgeHours || 24)) {
      await member.kick('Anti-Raid: طرد تلقائي أثناء غارة نشطة (حساب حديث جداً)').catch(() => {});
    }
  }
}

async function triggerRaidResponse(guild, joinCount, settings) {
  const lockdownDurationMs = 10 * 60_000; // 10 دقايق قفل افتراضي
  activeLockdowns.set(guild.id, Date.now() + lockdownDurationMs);
  setTimeout(() => activeLockdowns.delete(guild.id), lockdownDurationMs);

  logRaidIncident(guild.id, joinCount, settings.windowSeconds, settings.action);

  if (settings.action === 'lockdown') {
    try {
      const invites = await guild.invites.fetch().catch(() => null);
      if (invites) {
        for (const invite of invites.values()) {
          await invite.delete('Anti-Raid: قفل مؤقت أثناء غارة مشتبه بها').catch(() => {});
        }
      }
    } catch (err) {
      console.error('[AntiRaid] فشل حذف الدعوات:', err.message);
    }
  }

  const embed = new EmbedBuilder()
    .setColor(COLOR_ERROR)
    .setTitle('🚨 اشتباه غارة جماعية (Anti-Raid)')
    .setDescription(
      `انضم **${joinCount}** عضو خلال ${settings.windowSeconds} ثانية — تم تفعيل الحماية تلقائياً.\n` +
      `**الإجراء المتخذ:** ${
        settings.action === 'lockdown' ? '🔒 قفل الدعوات مؤقتاً (10 دقايق)'
        : settings.action === 'kick_new' ? '👢 طرد الحسابات الحديثة جداً أثناء الغارة'
        : '✅ تفعيل بوابة التوثيق الإجبارية'
      }`,
    )
    .setTimestamp();

  applyGuildBranding(embed, guild.id, { fallbackColor: COLOR_ERROR });

  await sendModLog(guild, embed);
}

module.exports = { checkRaid };
