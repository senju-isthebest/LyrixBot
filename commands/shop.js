const { SlashCommandBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { showShop } = require('../utils/shopHandler');
const { isFeatureEnabled } = require('../utils/database');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('shop')
    .setDescription('🛒 تصفح متجر السيرفر'),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!isFeatureEnabled(interaction.guild.id, 'shop')) {
      return interaction.reply({ content: t('misc.shopDisabled'), ephemeral: true });
    }
    return showShop(interaction);
  },
};
