const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { getQuestProgressToday } = require('../utils/database');
const { COLOR_PRIMARY } = require('../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('quests')
    .setDescription('🏆 تقدّمك بالمهام اليومية'),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    const rows = getQuestProgressToday(interaction.guildId, interaction.user.id);
    if (rows.length === 0) return interaction.reply({ content: t('misc.noQuests'), ephemeral: true });
    const lines = rows.map(r => {
      const pct = Math.min(1, r.progress / r.target);
      const bar = '█'.repeat(Math.round(pct * 10)) + '░'.repeat(10 - Math.round(pct * 10));
      return `${r.completed_at ? '✅' : '🔸'} ${r.metric === 'voice_minutes' ? '🎙️' : '💬'} **${r.title}**\n${bar} ${Math.min(r.progress, r.target)}/${r.target}${r.reward_points ? ` — 🎁 ${r.reward_points}` : ''}`;
    });
    const embed = new EmbedBuilder().setColor(COLOR_PRIMARY).setTitle('🏆 مهام اليوم').setDescription(lines.join('\n\n').slice(0, 4000));
    return interaction.reply({ embeds: [embed], ephemeral: true });
  },
};
