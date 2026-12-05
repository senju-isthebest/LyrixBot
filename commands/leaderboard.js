const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { buildLeaderboardPage }               = require('../utils/leaderboardView');
const { COLOR_ERROR, ALLOWED_VIEW_ROLE_IDS } = require('../utils/config');
const { getConfig }                          = require('../utils/configResolver');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('ترتيب جميع الاداريين حسب النقاط'),

  async execute(interaction) {
    const allowedViewRoleIds = getConfig(interaction.guild?.id, 'ALLOWED_VIEW_ROLE_IDS') || ALLOWED_VIEW_ROLE_IDS || [];
    if (allowedViewRoleIds.length > 0) {
      const hasRole = interaction.member.roles.cache.some(r => allowedViewRoleIds.includes(r.id));
      if (!hasRole) {
        const embed = new EmbedBuilder()
          .setColor(COLOR_ERROR)
          .setDescription('❌ ما عندك صلاحية استخدام هذا الأمر.');
        return interaction.reply({ embeds: [embed], ephemeral: true });
      }
    }

    await interaction.deferReply();
    const payload = await buildLeaderboardPage(interaction.guild, 0);
    await interaction.editReply(payload);
  }
};
