const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { submitPromotionRequest }            = require('../utils/promotionSystem');
const { hasAllowedRole }                    = require('../utils/checkAdminUser');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('request-promotion')
    .setDescription('قدّم طلب ترقية إذا كنت مؤهلاً'),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!hasAllowedRole(interaction.member)) {
      return interaction.reply({ content: t('misc.promotionNotTracked'), ephemeral: true });
    }
    await submitPromotionRequest(interaction);
  },
};
