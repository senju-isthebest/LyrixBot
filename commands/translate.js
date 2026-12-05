const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { translateText } = require('../utils/translate');
const { COLOR_PRIMARY, COLOR_ERROR } = require('../utils/config');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('translate')
    .setDescription('🌐 ترجمة نص')
    .addStringOption(o => o.setName('text').setDescription('النص المراد ترجمته').setRequired(true))
    .addStringOption(o => o.setName('to').setDescription('لغة الهدف (كود، مثال: en, ar, fr, es)').setRequired(true)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    const text = interaction.options.getString('text');
    const targetLang = interaction.options.getString('to').toLowerCase();

    await interaction.deferReply();

    try {
      const { translated, detectedSourceLang } = await translateText(text, targetLang);
      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(t('translate.title'))
        .addFields(
          { name: t('translate.original', { lang: detectedSourceLang }), value: text.slice(0, 1000) },
          { name: t('translate.translated', { lang: targetLang }), value: translated.slice(0, 1000) },
        );
      applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_PRIMARY });
      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      const embed = new EmbedBuilder().setColor(COLOR_ERROR).setDescription('❌ فشلت الترجمة — جرب مرة ثانية بعد شوي.');
      applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_ERROR });
      await interaction.editReply({ embeds: [embed] });
    }
  },
};
