const { EmbedBuilder } = require('discord.js');
const config = require('./config');
const { getGuildSettings } = require('./database');
const { getGuildBranding, applyGuildBranding } = require('./guildBranding');

function resolveWelcomeLeaveSettings(guildId) {
  const dbSettings = getGuildSettings(guildId);
  if (!dbSettings) {
    return {
      welcomeEnabled: config.WELCOME_ENABLED,
      welcomeChannelId: config.WELCOME_CHANNEL_ID,
      welcomeMessage: config.WELCOME_MESSAGE,
      welcomeDmEnabled: config.WELCOME_DM_ENABLED,
      leaveEnabled: config.LEAVE_ENABLED,
      leaveChannelId: config.LEAVE_CHANNEL_ID,
      leaveMessage: config.LEAVE_MESSAGE,
    };
  }
  return {
    welcomeEnabled: dbSettings.welcome_enabled !== null ? !!dbSettings.welcome_enabled : config.WELCOME_ENABLED,
    welcomeChannelId: dbSettings.welcome_channel_id || config.WELCOME_CHANNEL_ID,
    welcomeMessage: dbSettings.welcome_message || config.WELCOME_MESSAGE,
    welcomeDmEnabled: dbSettings.welcome_dm_enabled !== null ? !!dbSettings.welcome_dm_enabled : config.WELCOME_DM_ENABLED,
    leaveEnabled: dbSettings.leave_enabled !== null ? !!dbSettings.leave_enabled : config.LEAVE_ENABLED,
    leaveChannelId: dbSettings.leave_channel_id || config.LEAVE_CHANNEL_ID,
    leaveMessage: dbSettings.leave_message || config.LEAVE_MESSAGE,
  };
}

function formatTemplate(template, vars) {
  return template.replace(/\{(\w+)\}/g, (match, key) => (key in vars ? vars[key] : match));
}

async function sendWelcomeMessage(member, channelId, template, dmEnabled) {
  const vars = {
    user: `${member}`,
    username: member.user.username,
    server: member.guild.name,
    memberCount: member.guild.memberCount,
  };

  const text = formatTemplate(template, vars);
  const branding = getGuildBranding(member.guild.id);
  const embed = new EmbedBuilder()
    .setDescription(text)
    .setThumbnail(member.user.displayAvatarURL({ dynamic: true }))
    .setTimestamp();
  applyGuildBranding(embed, member.guild.id, { fallbackColor: config.COLOR_SUCCESS, footer: `العضو رقم ${member.guild.memberCount}` });
  if (branding.welcomeStyle === 'celebration') embed.setTitle(`🎉 أهلاً بك في ${member.guild.name}!`);
  if (branding.welcomeStyle === 'minimal') embed.setThumbnail(null);

  const channel = member.guild.channels.cache.get(channelId);
  if (channel) {
    await channel.send({ embeds: [embed] }).catch(err => console.error('[Welcome] فشل الإرسال:', err.message));
  } else {
    console.warn(`⚠️ [Welcome] قناة الترحيب غير موجودة: ${channelId}`);
  }

  if (dmEnabled) {
    await member.send({ embeds: [embed] }).catch(() => { });
  }
}

async function sendLeaveMessage(guild, user, memberCountAfterLeave, channelId, template) {
  const vars = {
    username: user.username,
    server: guild.name,
    memberCount: memberCountAfterLeave,
  };

  const text = formatTemplate(template, vars);
  const embed = new EmbedBuilder()
    .setDescription(text)
    .setThumbnail(user.displayAvatarURL({ dynamic: true }))
    .setTimestamp();
  applyGuildBranding(embed, guild.id, { fallbackColor: config.COLOR_ORANGE });

  const channel = guild.channels.cache.get(channelId);
  if (channel) {
    await channel.send({ embeds: [embed] }).catch(err => console.error('[Leave] فشل الإرسال:', err.message));
  } else {
    console.warn(`⚠️ [Leave] قناة المغادرة غير موجودة: ${channelId}`);
  }
}

module.exports = { formatTemplate, sendWelcomeMessage, sendLeaveMessage, resolveWelcomeLeaveSettings };
