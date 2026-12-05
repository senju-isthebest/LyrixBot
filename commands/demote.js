const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { COLOR_ERROR, COLOR_ORANGE } = require('../utils/config');
const { getConfig } = require('../utils/configResolver');
const { applyGuildBranding } = require('../utils/guildBranding');
const { requireDemotionApprover } = require('../utils/checkAdminUser');
const { getMemberCurrentTier } = require('../utils/promotionChecker');
const { logPromotion, getPromotionTiers } = require('../utils/database');
const { sendIfEnabled } = require('../utils/dmSettings');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('demote')
    .setDescription('⬇️ تنزيل رتبة عضو من الطاقم درجة واحدة')
    .addUserOption(o => o.setName('member').setDescription('العضو المراد تنزيله').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('سبب التنزيل').setRequired(false)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!await requireDemotionApprover(interaction)) return;

    const target = interaction.options.getUser('member');
    const reason = interaction.options.getString('reason') || t('mod.reasonUnspecified');

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) {
      return interaction.reply({ content: t('demote.notInServer'), ephemeral: true });
    }

    const { tier: currentTier, tierIndex } = getMemberCurrentTier(member);
    if (!currentTier) {
      return interaction.reply({ content: t('demote.noTier'), ephemeral: true });
    }

    if (tierIndex === 0) {
      return interaction.reply({ content: t('demote.lowest', { tier: currentTier.name }), ephemeral: true });
    }

    const previousTier = getPromotionTiers(interaction.guild.id)[tierIndex - 1];

    await interaction.deferReply({ ephemeral: true });

    const currentRole  = interaction.guild.roles.cache.get(currentTier.role_id);
    const previousRole = interaction.guild.roles.cache.get(previousTier.role_id);

    if (!previousRole) {
      return interaction.editReply({ content: t('demote.roleMissing', { tier: previousTier.name }) });
    }

    if (currentRole) await member.roles.remove(currentRole, t('demote.auditReason', { tag: interaction.user.tag, reason })).catch(() => {});
    await member.roles.add(previousRole, t('demote.auditReason', { tag: interaction.user.tag, reason })).catch(() => {});

    logPromotion(member.id, interaction.guild.id, currentTier.name, previousTier.name, 'demotion');

    const announcementChannel = interaction.guild.channels.cache.get(getConfig(interaction.guild.id, 'PROMOTION_ANNOUNCEMENTS_CHANNEL_ID'));
    if (announcementChannel) {
      const embed = new EmbedBuilder()
        .setTitle(t('demote.title'))
        .setThumbnail(member.displayAvatarURL({ dynamic: true }))
        .addFields(
          { name: t('demote.fMember'), value: `${member}`, inline: true },
          { name: t('demote.fFrom'), value: `**${currentTier.name}**`, inline: true },
          { name: t('demote.fTo'), value: `**${previousTier.name}**`, inline: true },
          { name: t('demote.fReason'), value: reason, inline: false },
          { name: t('demote.fBy'), value: `${interaction.user}`, inline: false },
        )
        .setTimestamp();
      applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_ORANGE });
      await announcementChannel.send({ embeds: [embed] }).catch(() => {});
    }

    const dmEmbed = new EmbedBuilder()
      .setTitle(botT({ guildId: interaction.guildId, user: member.user }, 'demote.dmTitle'))
      .setDescription(`تم تنزيلك من **${currentTier.name}** إلى **${previousTier.name}** في سيرفر **${interaction.guild.name}**`)
      .addFields({ name: botT({ guildId: interaction.guildId, user: member.user }, 'demote.fReasonPlain'), value: reason })
      .setTimestamp();
    applyGuildBranding(dmEmbed, interaction.guild.id, { fallbackColor: COLOR_ORANGE });
    await sendIfEnabled(target, interaction.guild.id, { embeds: [dmEmbed] });

    await interaction.editReply({ content: t('demote.done', { user: member, from: currentTier.name, to: previousTier.name }) });
  },
};
