const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const { botT } = require('./botI18n');

const {
  COLOR_GOLD,
  COLOR_SUCCESS,
  COLOR_ERROR,
  COLOR_PRIMARY,
  COLOR_CYAN,
} = require('./config');
const { getConfig } = require('./configResolver');
const { applyGuildBranding } = require('./guildBranding');

const {
  getUser,
  addPoints,
  logPromotion,
  createPromotionRequest,
  setPromotionRequestMessage,
  getPromotionRequest,
  getPendingRequest,
  hasApprovedRequest,
  claimPromotionRequest,
  addActivityFeedEntry,
  getPromotionTiers,
} = require('./database');

const { getMemberCurrentTier } = require('./promotionChecker');
const { sendIfEnabled } = require('./dmSettings');
const { grantEventAchievement } = require('./achievements');

function progressBar(current, total, length = 14) {
  if (total <= 0) return '░'.repeat(length);
  const pct    = Math.min(current / total, 1);
  const filled = Math.round(pct * length);
  const empty  = length - filled;
  const bar    = '█'.repeat(filled) + '░'.repeat(empty);
  const pctStr = Math.round(pct * 100);
  return `\`${bar}\` **${pctStr}%**`;
}

function nowTs() {
  return `<t:${Math.floor(Date.now() / 1000)}:F>`;
}

function buildRequestEmbed(member, currentTier, nextTier, points, requestId, status = 'pending') {
  const needed    = currentTier.points_required;
  const bar       = progressBar(points, needed);
  const isApproved = status === 'approved';

  const embed = new EmbedBuilder()
    .setTitle(botT(member.guild.id, isApproved ? 'promo.titleDone' : 'promo.titleRequest'))
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .addFields(
      {
        name: botT(member.guild.id, 'promo.fMember'),
        value: `${member.user} — \`${member.user.tag}\``,
        inline: false,
      },
      {
        name: botT(member.guild.id, 'promo.fCurrentRole'),
        value: `<@&${currentTier.role_id}>`,
        inline: true,
      },
      {
        name: botT(member.guild.id, 'promo.fRequestedRole'),
        value: `<@&${nextTier.role_id}>`,
        inline: true,
      },
      {
        name : '\u200B',
        value: '\u200B',
        inline: true,
      },
      {
        name: botT(member.guild.id, 'promo.fPoints'),
        value: `${bar}\n**${points}** / **${needed}** ${botT(member.guild.id, 'promo.pointsWord')}`,
        inline: false,
      },
      {
        name: botT(member.guild.id, 'promo.fMemberId'),
        value: `\`${member.id}\``,
        inline: true,
      },
      {
        name: botT(member.guild.id, 'promo.fRequestTime'),
        value: nowTs(),
        inline: true,
      },
    )
    .setTimestamp();
  applyGuildBranding(embed, member.guild.id, { fallbackColor: isApproved ? COLOR_SUCCESS : COLOR_GOLD, footer: botT(member.guild.id, 'promo.requestFooter', { id: requestId }) });

  return embed;
}

function buildAnnouncementEmbed(member, currentTier, nextTier, approver) {
  const embed = new EmbedBuilder()
    .setTitle(botT(member.guild.id, 'promo.announceTitle'))
    .setDescription(
      botT(member.guild.id, 'promo.announceBody', { user: member.user })
    )
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .addFields(
      {
        name: botT(member.guild.id, 'promo.fMember'),
        value: `${member.user}\n\`${member.user.tag}\``,
        inline: true,
      },
      {
        name: botT(member.guild.id, 'promo.fPrevRole'),
        value: `<@&${currentTier.role_id}>`,
        inline: true,
      },
      {
        name: botT(member.guild.id, 'promo.fNewRole'),
        value: `<@&${nextTier.role_id}>`,
        inline: true,
      },
      {
        name: botT(member.guild.id, 'promo.fApprovedBy'),
        value: `${approver}`,
        inline: false,
      },
      {
        name: botT(member.guild.id, 'promo.fPromoTime'),
        value: nowTs(),
        inline: true,
      },
    )
    .setTimestamp();
  return applyGuildBranding(embed, member.guild.id, { fallbackColor: COLOR_CYAN, footer: botT(member.guild.id, 'promo.systemFooter') });
}

async function submitPromotionRequest(interaction) {
  const member  = interaction.member;
  const guild   = interaction.guild;
  const guildId = guild.id;

  const { tier: currentTier, tierIndex } = getMemberCurrentTier(member);

  if (!currentTier) {
    return interaction.reply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setTitle(botT(interaction, 'promo.notEligible'))
        .setDescription(botT(interaction, 'promo.noRecognizedRole'))
      ],
      ephemeral: true,
    });
  }

  const nextTier = getPromotionTiers(interaction.guild.id)[tierIndex + 1];

  if (!nextTier) {
    return interaction.reply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(botT(interaction, 'promo.topRankTitle'))
        .setDescription(botT(interaction, 'promo.topRankBody', { tier: currentTier.name }))
      ],
      ephemeral: true,
    });
  }

  const userData = getUser(member.id, guildId);
  const points   = userData.points;
  const needed   = currentTier.points_required;

  if (points < needed) {
    const remaining = needed - points;
    const bar       = progressBar(points, needed);
    return interaction.reply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setTitle(botT(interaction, 'promo.notEnoughTitle'))
        .addFields(
          { name: botT(interaction, 'promo.fNeededFor'), value: `**${nextTier.name}**`, inline: true },
          { name: botT(interaction, 'promo.fYourPoints'), value: `**${points}** / **${needed}**`, inline: true },
          { name: '\u200B', value: '\u200B', inline: true },
          { name: botT(interaction, 'promo.fProgress'), value: botT(interaction, 'promo.needMore', { bar, remaining }), inline: false },
        )
        .setFooter({ text: botT(interaction, 'promo.keepGoing') })
      ],
      ephemeral: true,
    });
  }

  const existingPending  = getPendingRequest(member.id, guildId, nextTier.name);
  if (existingPending) {
    return interaction.reply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setTitle(botT(interaction, 'promo.pendingTitle'))
        .setDescription(botT(interaction, 'promo.pendingBody', { tier: nextTier.name }))
        .addFields({ name: botT(interaction, 'promo.fRequestNo'), value: `**#${existingPending.id}**`, inline: true })
      ],
      ephemeral: true,
    });
  }

  const alreadyApproved = hasApprovedRequest(member.id, guildId, nextTier.name);
  if (alreadyApproved) {
    return interaction.reply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setTitle(botT(interaction, 'promo.alreadyPromotedTitle'))
        .setDescription(botT(interaction, 'promo.alreadyPromotedBody', { tier: nextTier.name }))
      ],
      ephemeral: true,
    });
  }

  const requestId = createPromotionRequest(member.id, guildId, currentTier.name, nextTier.name, points);

  const requestsChannel = guild.channels.cache.get(getConfig(guild.id, 'PROMOTION_REQUESTS_CHANNEL_ID'));
  if (!requestsChannel) {
    return interaction.reply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setDescription(botT(interaction, 'promo.noChannel'))
      ],
      ephemeral: true,
    });
  }

  const embed = buildRequestEmbed(member, currentTier, nextTier, points, requestId);

  const promoteBtn = new ButtonBuilder()
    .setCustomId(`promote_approve:${requestId}`)
    .setLabel(botT(interaction, 'promo.btnPromote'))
    .setStyle(ButtonStyle.Success);

  const row = new ActionRowBuilder().addComponents(promoteBtn);

  let sentMsg;
  try {
    sentMsg = await requestsChannel.send({ embeds: [embed], components: [row] });
  } catch (err) {
    console.error('[PromotionSystem] فشل إرسال رسالة الطلب:', err);
    return interaction.reply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setDescription(botT(interaction, 'promo.sendFailed'))
      ],
      ephemeral: true,
    });
  }

  setPromotionRequestMessage(requestId, sentMsg.id, requestsChannel.id);

  await interaction.reply({
    embeds: [new EmbedBuilder()
      .setColor(COLOR_SUCCESS)
      .setTitle(botT(interaction, 'promo.sentTitle'))
      .addFields(
        { name: botT(interaction, 'promo.fRequestedPromotion'), value: `**${currentTier.name}** → **${nextTier.name}**`, inline: false },
        { name: botT(interaction, 'promo.fYourPointsShort'), value: `**${points}** / **${needed}**`, inline: true },
        { name: botT(interaction, 'promo.fRequestNo'), value: `**#${requestId}**`, inline: true },
      )
      .setDescription(botT(interaction, 'promo.sentBody'))
      .setFooter({ text: 'Lyrix Staff System' })
    ],
    ephemeral: true,
  });
}

async function handlePromoteButton(interaction, client) {
  const guild  = interaction.guild;
  const clicker = interaction.member;

  const approverRoleIds = getConfig(guild.id, 'PROMOTION_APPROVER_ROLE_IDS') || [];
  const hasPermission = approverRoleIds.some(rid =>
    clicker.roles.cache.has(rid)
  );

  if (!hasPermission) {
    return interaction.reply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setDescription(botT(interaction, 'promo.noApprovePermission'))
      ],
      ephemeral: true,
    });
  }

  const requestId = parseInt(interaction.customId.split(':')[1], 10);
  const request   = getPromotionRequest(requestId);

  if (!request || request.guild_id !== guild.id) {
    return interaction.reply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setDescription(botT(interaction, 'promo.requestNotFound'))
      ],
      ephemeral: true,
    });
  }

  if (request.status !== 'pending') {
    return interaction.reply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setDescription(botT(interaction, 'promo.alreadyProcessed'))
      ],
      ephemeral: true,
    });
  }

  const targetMember = await guild.members.fetch(request.user_id).catch(() => null);
  if (!targetMember) {
    return interaction.reply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setDescription(botT(interaction, 'promo.memberLeft'))
      ],
      ephemeral: true,
    });
  }

  const guildTiers = getPromotionTiers(interaction.guild.id);
  const currentTierData = guildTiers.find(t => t.name === request.from_tier);
  const nextTierData    = guildTiers.find(t => t.name === request.to_tier);

  if (!currentTierData || !nextTierData) {
    return interaction.reply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setDescription(botT(interaction, 'promo.badTierConfig'))
      ],
      ephemeral: true,
    });
  }

  await interaction.deferReply({ ephemeral: true });

  const claimed = claimPromotionRequest(requestId, clicker.id);
  if (!claimed) {
    return interaction.editReply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setDescription(botT(interaction, 'promo.processedByOther'))
      ],
    });
  }

  try {
    const newRole = guild.roles.cache.get(nextTierData.role_id);
    if (!newRole) throw new Error(botT(guild.id, 'promo.roleMissing', { id: nextTierData.role_id }));

    await targetMember.roles.add(newRole, botT(guild.id, 'promo.roleAddReason', { tag: clicker.user.tag, id: requestId }));

    const oldRole = currentTierData.role_id ? guild.roles.cache.get(currentTierData.role_id) : null;
    if (oldRole && targetMember.roles.cache.has(oldRole.id)) {
      await targetMember.roles.remove(oldRole, botT(guild.id, 'promo.roleRemoveReason', { id: requestId })).catch(() => {});
    }

    const pointsNeeded = currentTierData.points_required;
    addPoints(
      targetMember.id,
      guild.id,
      -pointsNeeded,
      botT(guild.id, 'promo.deductReason', { tier: nextTierData.name }),
      clicker.id
    );

    logPromotion(targetMember.id, guild.id, currentTierData.name, nextTierData.name);
    addActivityFeedEntry(guild.id, botT(guild.id, 'promo.feedEntry', { from: currentTierData.name, to: nextTierData.name }), '🎉');
    await grantEventAchievement(targetMember.user, guild.id, 'first_promotion').catch(() => {});

    const disabledBtn = new ButtonBuilder()
      .setCustomId(`promote_done:${requestId}`)
      .setLabel(botT(interaction, 'promo.btnDone', { tag: clicker.user.tag }))
      .setStyle(ButtonStyle.Success)
      .setDisabled(true);

    const disabledRow = new ActionRowBuilder().addComponents(disabledBtn);

    const updatedEmbed = buildRequestEmbed(
      targetMember, currentTierData, nextTierData,
      request.points_at_request, requestId, 'approved'
    ).addFields({
      name: botT(interaction, 'promo.fApprovedBy'),
      value: `${clicker.user} — \`${clicker.user.tag}\``,
      inline: false,
    });

    await interaction.message.edit({ embeds: [updatedEmbed], components: [disabledRow] });

    const announcementChannel = guild.channels.cache.get(getConfig(guild.id, 'PROMOTION_ANNOUNCEMENTS_CHANNEL_ID'));
    if (announcementChannel) {
      const announcementEmbed = buildAnnouncementEmbed(
        targetMember, currentTierData, nextTierData, clicker.user
      );
      await announcementChannel.send({
        content: `${targetMember.user}`,
        embeds : [announcementEmbed],
      });
    }

    const dmEmbed = new EmbedBuilder()
      .setTitle(botT({ guildId: guild.id, user: targetMember.user }, 'promo.dmTitle'))
      .setThumbnail(guild.iconURL({ size: 128 }))
      .addFields(
        { name: botT({ guildId: guild.id, user: targetMember.user }, 'promo.fPrevRole'), value: `**${currentTierData.name}**`, inline: true },
        { name: botT({ guildId: guild.id, user: targetMember.user }, 'promo.fNewRole'), value: `**${nextTierData.name}**`,  inline: true },
        { name: '\u200B', value: '\u200B', inline: true },
        { name: botT({ guildId: guild.id, user: targetMember.user }, 'promo.fApprovedBy2'),     value: `${clicker.user.tag}`, inline: true },
        { name: botT({ guildId: guild.id, user: targetMember.user }, 'promo.fPromoTime'),    value: nowTs(),               inline: true },
        { name: botT({ guildId: guild.id, user: targetMember.user }, 'promo.fServer'),         value: `**${guild.name}**`,   inline: true },
      );
    applyGuildBranding(dmEmbed, guild.id, { fallbackColor: COLOR_CYAN, footer: botT({ guildId: guild.id, user: targetMember.user }, 'promo.dmFooter') });

    await sendIfEnabled(targetMember.user, guild.id, { embeds: [dmEmbed] });

    await interaction.editReply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_SUCCESS)
        .setTitle(botT(interaction, 'promo.successTitle'))
        .addFields(
          { name: botT(interaction, 'promo.fMember'),        value: `${targetMember.user.tag}`, inline: true },
          { name: botT(interaction, 'promo.fNewRole'), value: `**${nextTierData.name}**`, inline: true },
          { name: botT(interaction, 'promo.fDeducted'), value: botT(interaction, 'promo.pointsValue', { n: pointsNeeded }), inline: true },
        )
      ],
    });

    console.log(`[PromotionSystem] ✅ ${targetMember.user.tag} رُقِّي إلى ${nextTierData.name} بواسطة ${clicker.user.tag}`);

  } catch (err) {
    console.error('[PromotionSystem] خطأ في تنفيذ الترقية:', err);
    await interaction.editReply({
      embeds: [new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setTitle(botT(interaction, 'promo.failedTitle'))
        .setDescription(`${botT(interaction, 'promo.failedBody')}\n\`\`\`${err.message}\`\`\``)
      ],
    });
  }
}

module.exports = { submitPromotionRequest, handlePromoteButton };
