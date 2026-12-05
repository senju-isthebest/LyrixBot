const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { setPoints, getUser }   = require('../utils/database');
const { checkPromotion }       = require('../utils/promotionChecker');
const { COLOR_ORANGE, COLOR_GOLD } = require('../utils/config');
const { checkAllowedAdmin, hasAllowedRole }    = require('../utils/checkAdminUser');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setpoints')
    .setDescription('تعيين نقاط محددة لاداري')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption(o => o.setName('user').setDescription('الاداري').setRequired(true))
    .addIntegerOption(o => o.setName('points').setDescription('عدد النقاط الجديد').setRequired(true).setMinValue(0)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!await checkAllowedAdmin(interaction)) return;

    const target = interaction.options.getUser('user');
    const pts    = interaction.options.getInteger('points');

    if (target.bot) return interaction.reply({ content: t('pts.botsNoPoints'), ephemeral: true });

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member || !hasAllowedRole(member)) {
      return interaction.reply({ content: t('pts.targetNotTracked'), ephemeral: true });
    }

    setPoints(target.id, interaction.guild.id, pts, t('pts.manualSetReason'), interaction.user.id);
    const updated = getUser(target.id, interaction.guild.id);

    const embed = new EmbedBuilder()
      .setDescription(`✏️ تم تعيين نقاط <@${target.id}> إلى **${updated.points}** نقطة`);
    applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_ORANGE });

    await interaction.reply({ embeds: [embed] });

    const eligible = await checkPromotion(interaction.client, target.id, interaction.guild.id, updated.points);
    if (eligible) {
      try {
        const { currentTier, nextTier } = eligible;
        const dmEmbed = new EmbedBuilder()
          .setTitle(t('pts.eligibleTitle'))
          .setDescription(
            t('pts.eligibleBody', { from: currentTier.name, to: nextTier.name })
          );
        applyGuildBranding(dmEmbed, interaction.guild.id, { fallbackColor: COLOR_GOLD });
        await target.send({ embeds: [dmEmbed] });
      } catch (_) {}
    }
  }
};
