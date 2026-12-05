const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { getUser, addPoints }   = require('../utils/database');
const { checkPromotion }       = require('../utils/promotionChecker');
const { COLOR_SUCCESS, POINTS_LOG_CHANNEL_ID } = require('../utils/config');
const { getConfig } = require('../utils/configResolver');
const { checkAllowedAdmin, hasAllowedRole } = require('../utils/checkAdminUser');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('addpoints')
    .setDescription('أضف نقاط لاداري')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption(o => o.setName('user').setDescription('العضو').setRequired(true))
    .addIntegerOption(o => o.setName('points').setDescription('عدد النقاط').setRequired(true).setMinValue(1))
    .addStringOption(o => o.setName('reason').setDescription('السبب (اختياري)').setRequired(false)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!await checkAllowedAdmin(interaction)) return;

    const target = interaction.options.getUser('user');
    const pts = interaction.options.getInteger('points');
    const reason = interaction.options.getString('reason') || t('pts.noReason');

    if (target.bot)
      return interaction.reply({ content: t('pts.cannotAddToBot'), ephemeral: true });

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member || !hasAllowedRole(member)) {
      return interaction.reply({ content: t('pts.targetNotTracked'), ephemeral: true });
    }

    addPoints(target.id, interaction.guild.id, pts, reason, interaction.user.id);
    const updated = getUser(target.id, interaction.guild.id);

    const embed = new EmbedBuilder()
      .setDescription(
        t('pts.gained', { user: target, amount: t(pts === 1 ? 'pts.amountOne' : 'pts.amountMany', { n: pts }), reason, balance: updated.points })
      );
    applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_SUCCESS });

    await interaction.reply({ embeds: [embed] });

    const pointsLogChannelId = getConfig(interaction.guild.id, 'POINTS_LOG_CHANNEL_ID') || POINTS_LOG_CHANNEL_ID;
    const logChannel = interaction.guild.channels.cache.get(pointsLogChannelId);
    if (logChannel) {
      const logEmbed = new EmbedBuilder()
        .setDescription(
          t('pts.gained', { user: target, amount: t(pts === 1 ? 'pts.amountOne' : 'pts.amountMany', { n: pts }), reason, balance: updated.points })
        );
      applyGuildBranding(logEmbed, interaction.guild.id, { fallbackColor: COLOR_SUCCESS });
      logChannel.send({ embeds: [logEmbed] });
    }

    // فحص الترقية
    await checkPromotion(interaction.client, target.id, interaction.guild.id, updated.points);
  }
};