const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { claimDaily, getDailyStreak } = require('../utils/database');
const { getConfig } = require('../utils/configResolver');
const { COLOR_SUCCESS } = require('../utils/config');

function rewardFor(guildId, streak) {
  const base = Number(getConfig(guildId, 'DAILY_BASE_POINTS')) || 0;
  const bonus = Number(getConfig(guildId, 'DAILY_STREAK_BONUS')) || 0;
  const cap = Number(getConfig(guildId, 'DAILY_STREAK_CAP')) || 0;
  return base + bonus * Math.min(Math.max(streak - 1, 0), cap);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('daily')
    .setDescription('🔥 استلم مكافأتك اليومية وحافظ على التتابع'),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    const guildId = interaction.guildId;
    if (!getConfig(guildId, 'DAILY_ENABLED')) {
      return interaction.reply({ content: t('daily.disabled'), ephemeral: true });
    }
    const r = claimDaily(guildId, interaction.user.id, (streak) => rewardFor(guildId, streak));
    if (!r.claimed) {
      return interaction.reply({ content: t('daily.alreadyClaimed', { streak: r.streak }), ephemeral: true });
    }
    const embed = new EmbedBuilder()
      .setColor(COLOR_SUCCESS)
      .setTitle(t('daily.title'))
      .setDescription(`حصلت على **${r.points}** نقطة!\nالتتابع: **${r.streak}** 🔥 (أفضل تتابع: ${r.best})`);
    return interaction.reply({ embeds: [embed], ephemeral: true });
  },

  _rewardFor: rewardFor,
};
