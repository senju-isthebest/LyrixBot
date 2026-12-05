const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { botT } = require('../../utils/botI18n');
const { stopPlayer, getState } = require('../../utils/islamic/surahPlayer');
const { applyGuildBranding } = require('../../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('quran-stop')
    .setDescription('⏹️ إيقاف التلاوة والخروج من القناة الصوتية'),

  async execute(interaction, client) {
    const t = (key, vars) => botT(interaction, key, vars);
    const state = getState(interaction.guildId);
    if (!state) {
      return interaction.reply({ content: t('islamic.noActiveRecitation'), ephemeral: true });
    }
    stopPlayer(interaction.guildId);
    const embed = new EmbedBuilder()
      .setColor(0xED4245)
      .setDescription('⏹️ تم إيقاف التلاوة والخروج من القناة الصوتية.')
      .setFooter({ text: process.env.FOOTER_TEXT || '✨ Lyrix Bot' });
    applyGuildBranding(embed, interaction.guild.id, { fallbackColor: 0xED4245, footer: process.env.FOOTER_TEXT || '✨ Lyrix Bot' });
    await interaction.reply({ embeds: [embed] });
  },
};
