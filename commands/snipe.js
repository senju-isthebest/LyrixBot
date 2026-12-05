const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { getSnipe } = require('../utils/snipeCache');
const { COLOR_PRIMARY } = require('../utils/config');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('snipe')
    .setDescription('🎯 يعرض آخر رسالة محذوفة بهذي القناة'),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    const snipe = getSnipe(interaction.channel.id);
    if (!snipe) return interaction.reply({ content: t('snipe.none'), ephemeral: true });

    const embed = new EmbedBuilder()
      .setColor(COLOR_PRIMARY)
      .setAuthor({ name: snipe.authorTag, iconURL: snipe.avatarURL || undefined })
      .setDescription(snipe.content)
      .setFooter({ text: t('snipe.deleted') })
      .setTimestamp(snipe.timestamp);

    applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_PRIMARY, footer: t('snipe.deleted') });

    return interaction.reply({ embeds: [embed] });
  },
};
