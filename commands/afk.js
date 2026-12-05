const { SlashCommandBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { setAfk } = require('../utils/database');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('afk')
    .setDescription('💤 خلّي حالتك AFK — يرد البوت تلقائياً على أي منشن ليك')
    .addStringOption(o => o.setName('reason').setDescription('السبب (اختياري)').setRequired(false)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    const reason = interaction.options.getString('reason') || t('afk.defaultReason');
    setAfk(interaction.guild.id, interaction.user.id, reason);
    await interaction.reply({ content: t('afk.set', { reason }) });
  },
};
