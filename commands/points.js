const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { getUser, getUserRank } = require('../utils/database');
const { COLOR_PRIMARY }        = require('../utils/config');
const { hasAllowedRole }      = require('../utils/checkAdminUser');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('points')
    .setDescription('شوف نقاطك او نقاط اداري ثاني')
    .addUserOption(o =>
      o.setName('user').setDescription('العضو (اختياري)').setRequired(false)
    ),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    const target = interaction.options.getUser('user') || interaction.user;

    if (target.bot) {
      return interaction.reply({ content: t('pts.botsNoPoints'), ephemeral: true });
    }

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) {
      return interaction.reply({ content: t('pts.memberNotFound'), ephemeral: true });
    }

    if (!hasAllowedRole(member)) {
      return interaction.reply({ content: t('pts.targetNotTracked'), ephemeral: true });
    }

    const data = getUser(target.id, interaction.guild.id);
    const rank = data.points > 0 ? `**#${getUserRank(target.id, interaction.guild.id)}**` : t('pts.unranked');

    const embed = new EmbedBuilder()
      .setColor(COLOR_PRIMARY)
      .setAuthor({ name: member.displayName, iconURL: target.displayAvatarURL() })
      .setThumbnail(target.displayAvatarURL({ size: 128 }))
      .addFields(
        { name: t('pts.fieldPoints'), value: t('pts.pointsValue', { n: data.points.toLocaleString() }), inline: true },
        { name: t('pts.fieldRank'), value: rank, inline: true },
      )
      .setFooter({ text: interaction.guild.name })
      .setTimestamp();

    await interaction.reply({ embeds: [embed], ephemeral: true });
  }
};
