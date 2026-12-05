const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { ALLOWED_ADMIN_ROLE_IDS, COLOR_ERROR, COLOR_SUCCESS } = require('../utils/config');
const { getConfig } = require('../utils/configResolver');
const { applyGuildBranding } = require('../utils/guildBranding');
const { activateBonus } = require('../utils/bonusManager');
const { addScheduledBonus } = require('../utils/database');
const { parseDurationToMs, discordTimestamp } = require('../utils/timeParser');

const MAX_MULTIPLIER = 10;

function hasBonusPermission(interaction) {
  const allowedAdminRoleIds = getConfig(interaction.guild?.id, 'ALLOWED_ADMIN_ROLE_IDS') || ALLOWED_ADMIN_ROLE_IDS || [];
  if (allowedAdminRoleIds.length === 0) return true;
  return interaction.member?.roles?.cache?.some(role => allowedAdminRoleIds.includes(role.id));
}

function errorEmbed(description) {
  return new EmbedBuilder()
    .setColor(COLOR_ERROR)
    .setTitle('Bonus Points')
    .setDescription(description)
    .setTimestamp();
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('points-bonus')
    .setDescription('تفعيل أو جدولة مضاعف نقاط مؤقت')
    .addSubcommand(sub => sub
      .setName('now')
      .setDescription('تفعيل مضاعف النقاط فوراً لمدة محددة')
      .addIntegerOption(option => option
        .setName('multiplier')
        .setDescription('المضاعف المطلوب، مثال: 3 يعني x3')
        .setRequired(true)
        .setMinValue(2)
        .setMaxValue(MAX_MULTIPLIER))
      .addStringOption(option => option
        .setName('duration')
        .setDescription('مدة البونص مثل 30m، 12h، 3d')
        .setRequired(true)))
    .addSubcommand(sub => sub
      .setName('schedule')
      .setDescription('جدولة مضاعف نقاط لوقت لاحق')
      .addIntegerOption(option => option
        .setName('multiplier')
        .setDescription('المضاعف المطلوب، مثال: 3 يعني x3')
        .setRequired(true)
        .setMinValue(2)
        .setMaxValue(MAX_MULTIPLIER))
      .addStringOption(option => option
        .setName('duration')
        .setDescription('مدة البونص مثل 30m، 12h، 3d')
        .setRequired(true))
      .addStringOption(option => option
        .setName('start_time')
        .setDescription('وقت البداية بصيغة YYYY-MM-DD HH:MM (مثال: 2026-06-02 15:00)')
        .setRequired(true))),

  async execute(interaction) {
    try {
      if (!hasBonusPermission(interaction)) {
        return interaction.reply({
          embeds: [errorEmbed(botT(interaction, 'bonus.noPermission'))],
          ephemeral: true,
        });
      }

      const sub = interaction.options.getSubcommand();

      if (sub === 'now') {
        return handleNow(interaction);
      }

      if (sub === 'schedule') {
        return handleSchedule(interaction);
      }
    } catch (err) {
      console.error('[BonusPoints] /points-bonus failed:', err);
      return interaction.reply({
        embeds: [errorEmbed(botT(interaction, 'bonus.errorProcess'))],
        ephemeral: true,
      }).catch(() => {});
    }
  },

  hasBonusPermission,
  errorEmbed,
  MAX_MULTIPLIER,
};

async function handleNow(interaction) {
  try {
    const multiplier = interaction.options.getInteger('multiplier');
    const duration = interaction.options.getString('duration');

    const now = Math.floor(Date.now() / 1000);

    const durationMs = parseDurationToMs(duration);
    if (!durationMs) {
      return interaction.reply({
        embeds: [errorEmbed(botT(interaction, 'bonus.invalidDuration'))],
        ephemeral: true,
      });
    }

    const endTimestamp = now + Math.floor(durationMs / 1000);

    const bonus = activateBonus({
      guildId: interaction.guild.id,
      multiplier,
      endTimestamp,
      activatedById: interaction.user.id,
    });

    const embed = new EmbedBuilder()
      .setTitle(botT(interaction, 'bonus.activatedTitle'))
      .setDescription(`تم تفعيل مضاعف النقاط **x${bonus.multiplier}** بنجاح.`)
      .addFields(
        { name: botT(interaction, 'bonus.fieldStart'), value: `${discordTimestamp(bonus.startTimestamp, 'F')}\n${discordTimestamp(bonus.startTimestamp, 'R')}`, inline: true },
        { name: botT(interaction, 'bonus.fieldEnd'), value: `${discordTimestamp(bonus.endTimestamp, 'F')}\n${discordTimestamp(bonus.endTimestamp, 'R')}`, inline: true },
        { name: botT(interaction, 'bonus.fieldBy'), value: `${interaction.user}`, inline: true },
      )
      .setTimestamp();
    applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_SUCCESS });

    return interaction.reply({ embeds: [embed] });
  } catch (err) {
    console.error('[BonusPoints] handleNow error:', err);
    return interaction.reply({
      embeds: [errorEmbed(botT(interaction, 'bonus.errorActivate'))],
      ephemeral: true,
    });
  }
}

async function handleSchedule(interaction) {
  try {
    const multiplier = interaction.options.getInteger('multiplier');
    const duration = interaction.options.getString('duration');
    const startTimeInput = interaction.options.getString('start_time');

    const startTimestamp = parseStrictDate(startTimeInput);
    if (startTimestamp === null) {
      return interaction.reply({
        embeds: [errorEmbed(botT(interaction, 'bonus.invalidStart'))],
        ephemeral: true,
      });
    }

    const now = Math.floor(Date.now() / 1000);
    if (startTimestamp <= now) {
      return interaction.reply({
        embeds: [errorEmbed(botT(interaction, 'bonus.startInPast'))],
        ephemeral: true,
      });
    }

    const durationMs = parseDurationToMs(duration);
    if (!durationMs) {
      return interaction.reply({
        embeds: [errorEmbed(botT(interaction, 'bonus.invalidDuration'))],
        ephemeral: true,
      });
    }

    const endTimestamp = startTimestamp + Math.floor(durationMs / 1000);

    addScheduledBonus({
      guildId: interaction.guild.id,
      multiplier,
      startTimestamp,
      endTimestamp,
      activatedById: interaction.user.id,
    });

    const durationDisplay = formatDuration(durationMs, interaction);

    const embed = new EmbedBuilder()
      .setTitle(botT(interaction, 'bonus.scheduledTitle'))
      .setDescription('تم حفظ الجدولة في قاعدة البيانات. سيتم التفعيل تلقائياً عند حلول الوقت المحدد.')
      .addFields(
        { name: botT(interaction, 'bonus.fieldMultiplier'), value: `**x${multiplier}**`, inline: true },
        { name: botT(interaction, 'bonus.fieldDuration'), value: durationDisplay, inline: true },
        { name: botT(interaction, 'bonus.fieldStartTime'), value: `${discordTimestamp(startTimestamp, 'F')}\n${discordTimestamp(startTimestamp, 'R')}`, inline: false },
        { name: botT(interaction, 'bonus.fieldEndTime'), value: `${discordTimestamp(endTimestamp, 'F')}\n${discordTimestamp(endTimestamp, 'R')}`, inline: false },
        { name: botT(interaction, 'bonus.fieldStatus'), value: botT(interaction, 'bonus.statusPending'), inline: false },
      )
      .setTimestamp();
    applyGuildBranding(embed, interaction.guild.id, { fallbackColor: 0x2B2D31, footer: botT(interaction, 'bonus.autoActivateFooter') });

    return interaction.reply({ embeds: [embed] });
  } catch (err) {
    console.error('[BonusPoints] handleSchedule error:', err);
    return interaction.reply({
      embeds: [errorEmbed(botT(interaction, 'bonus.errorSchedule'))],
      ephemeral: true,
    });
  }
}

function parseStrictDate(input) {
  if (!input || typeof input !== 'string') return null;

  const trimmed = input.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})$/);
  if (!match) return null;

  const [, yearStr, monthStr, dayStr, hourStr, minStr] = match;
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10) - 1;
  const day = parseInt(dayStr, 10);
  const hour = parseInt(hourStr, 10);
  const min = parseInt(minStr, 10);

  if (month < 0 || month > 11) return null;
  if (day < 1 || day > 31) return null;
  if (hour < 0 || hour > 23) return null;
  if (min < 0 || min > 59) return null;

  const date = new Date(year, month, day, hour, min, 0, 0);

  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) {
    return null;
  }

  return Math.floor(date.getTime() / 1000);
}

function formatDuration(ms, ctx) {
  const seconds = Math.floor(ms / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  const parts = [];
  if (days > 0) parts.push(botT(ctx, 'bonus.durDays', { n: days }));
  if (hours > 0) parts.push(botT(ctx, 'bonus.durHours', { n: hours }));
  if (minutes > 0) parts.push(botT(ctx, 'bonus.durMinutes', { n: minutes }));

  return parts.join(botT(ctx, 'bonus.durJoin')) || botT(ctx, 'bonus.durLessThanMinute');
}
