const {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { botT } = require('./botI18n');
const applyTypes = require('./applyTypes');
const { getApprovedRoleIds, getReviewChannelId } = applyTypes;
const { getConfig } = require('./configResolver');
const {
  getPendingApplication, createApplication, setApplicationLogMessage,
  getApplySettings, isBlacklisted, getLastRejectedApplication,
  resolveApplication, getApplicationById, getApplyQuestions,
  addNotification,
} = require('./database');
const { requireApplicationReviewer, canDecideApplicationType } = require('./checkAdminUser');
const { sendIfEnabled } = require('./dmSettings');
const { applyGuildBranding } = require('./guildBranding');
const { grantEventAchievement } = require('./achievements');

function getEffectiveQuestions(typeKey, guildId) {
  return applyTypes.getTypeQuestions(guildId, typeKey);
}

const FOOTER_TEXT = process.env.FOOTER_TEXT || '✨ Lyrix Bot';
const FOOTER_ICON = process.env.FOOTER_ICON || null;

function footer() {
  return { text: FOOTER_TEXT, ...(FOOTER_ICON ? { iconURL: FOOTER_ICON } : {}) };
}

function checkSubmissionBlockers(userId, guildId, typeKey) {
  const settings = getApplySettings(guildId);
  if (!settings.is_open) {
    return botT(guildId, 'apply.closed');
  }

  if (isBlacklisted(userId, guildId)) {
    return botT(guildId, 'apply.blacklisted');
  }

  const lastRejected = getLastRejectedApplication(userId, guildId, typeKey);
  const applyCooldownDays = applyTypes.effectiveCooldownDays(guildId, typeKey);
  if (lastRejected && applyCooldownDays > 0) {
    const reviewedAtMs = new Date(lastRejected.reviewed_at.replace(' ', 'T')).getTime();
    const cooldownMs   = applyCooldownDays * 24 * 60 * 60 * 1000;
    const unlockAtMs   = reviewedAtMs + cooldownMs;
    if (!isNaN(unlockAtMs) && Date.now() < unlockAtMs) {
      const unlockTs = Math.floor(unlockAtMs / 1000);
      return botT(guildId, 'apply.cooldown', { rel: `<t:${unlockTs}:R>`, abs: `<t:${unlockTs}:F>` });
    }
  }

  const pending = getPendingApplication(userId, guildId);
  if (pending) {
    const pendingType = applyTypes.resolveType(guildId, pending.type)?.label || pending.type;
    return botT(guildId, 'apply.pendingExists', { type: pendingType });
  }

  return null;
}

function buildAdminReviewEmbed(user, applicationId, type, answers, statusOverride = null, questions = null, guildId = null) {
  const qs = questions || type.questions;
  const embed = new EmbedBuilder()
    .setAuthor({ name: user.username, iconURL: user.displayAvatarURL({ dynamic: true }) })
    .setTitle(botT(guildId, 'apply.reviewTitle', { type: type.label }))
    .setThumbnail(user.displayAvatarURL({ dynamic: true }))
    .setTimestamp()
    .addFields(
      ...qs.map(q => ({ name: q.label, value: `\`${answers[q.id]}\``, inline: true })),
      { name: '\u200B', value: '\u200B' },
      { name: botT(guildId, 'apply.fMember'), value: `${user} — \`${user.id}\``, inline: false },
      { name: botT(guildId, 'apply.fRequestNo'), value: `\`#${applicationId}\``, inline: false },
    );

  const semanticColor = statusOverride === 'accepted' ? 0x57F287 : statusOverride === 'rejected' ? 0xED4245 : 0x2f3136;
  return guildId ? applyGuildBranding(embed, guildId, { fallbackColor: semanticColor }) : embed.setColor(semanticColor).setFooter(footer());
}

function buildReviewButtons(applicationId, disabled = false, ctx = 'ar') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`apply_accept_${applicationId}`).setLabel(botT(ctx, 'apply.btnAccept')).setStyle(ButtonStyle.Success).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`apply_reject_${applicationId}`).setLabel(botT(ctx, 'apply.btnReject')).setStyle(ButtonStyle.Danger).setDisabled(disabled),
  );
}

async function resolveApplicationDecision(guild, application, decision, reviewerId, reason, adminMessage = null) {
  const type = applyTypes.resolveType(guild.id, application.type);
  if (!type) return { ok: false, reason: botT(guild.id, 'apply.unknownTypeConfig') };

  const claimed = resolveApplication(application.id, decision === 'accept' ? 'accepted' : 'rejected', reviewerId, reason, guild.id);
  if (!claimed) return { ok: false, reason: botT(guild.id, 'apply.processedByOther') };

  const target = await guild.members.fetch(application.user_id).catch(() => null);
  const accepted = decision === 'accept';

  let roleAssigned = false;
  if (accepted && target) {
    const roleIds = getApprovedRoleIds(guild.id, application.type);
    for (const roleId of roleIds) {
      const role = guild.roles.cache.get(roleId);
      if (!role) continue;
      await target.roles.add(role).then(() => { roleAssigned = true; }).catch(err => {
        console.error('[Apply Result] فشل تعيين الرتبة:', err);
      });
    }
  }

  if (adminMessage) {
    try {
      const answers = JSON.parse(application.answers);
      const user = target?.user ?? await guild.client.users.fetch(application.user_id).catch(() => null);
      const updatedEmbed = user
        ? buildAdminReviewEmbed(user, application.id, type, answers, accepted ? 'accepted' : 'rejected', getEffectiveQuestions(application.type, guild.id), guild.id)
        : EmbedBuilder.from(adminMessage.embeds[0]);
      updatedEmbed.addFields(
        { name: botT(guild.id, accepted ? 'apply.fAcceptedBy' : 'apply.fRejectedBy'), value: `<@${reviewerId}>`, inline: true },
        ...(reason ? [{ name: botT(guild.id, 'apply.fReason'), value: reason, inline: true }] : []),
      );
      await adminMessage.edit({ embeds: [updatedEmbed], components: [buildReviewButtons(application.id, true, guild.id)] });
    } catch (err) {
      console.error('[Apply Result] فشل تحديث رسالة المراجعة:', err);
    }
  }

  if (target) {
    const dmEmbed = new EmbedBuilder()
      .setTitle(botT({ guildId: guild.id, user: target.user }, accepted ? 'apply.dmTitleAccepted' : 'apply.dmTitleRejected', { type: type.label }))
      .setDescription(
        accepted
          ? botT({ guildId: guild.id, user: target.user }, 'apply.dmBodyAccepted', { type: type.label, guild: guild.name })
          : botT({ guildId: guild.id, user: target.user }, 'apply.dmBodyRejected', { type: type.label, guild: guild.name })
      )
      .setThumbnail(guild.iconURL({ dynamic: true }))
      .setTimestamp();
    if (reason) dmEmbed.addFields({ name: botT({ guildId: guild.id, user: target.user }, 'apply.fReason'), value: reason });
    applyGuildBranding(dmEmbed, guild.id, { fallbackColor: accepted ? 0x57F287 : 0xED4245 });

    await sendIfEnabled(target.user, guild.id, { embeds: [dmEmbed] });
  }

  addNotification(
    guild.id, application.user_id,
    botT(guild.id, accepted ? 'apply.notifAccepted' : 'apply.notifRejected', { type: type.label }),
    reason || null,
    accepted ? 'success' : 'error',
  );

  return { ok: true, roleAssigned };
}

async function handleApplyInteraction(interaction, client) {
  const id = interaction.customId;

  if (interaction.isButton() && id.startsWith('apply_button_')) {
    const typeKey = id.replace('apply_button_', '');
    const type    = applyTypes.getApplicableTypes(interaction.guildId)[typeKey];
    if (!type) return interaction.reply({ content: botT(interaction, 'apply.unknownType'), ephemeral: true });

    const blocker = checkSubmissionBlockers(interaction.user.id, interaction.guildId, typeKey);
    if (blocker) return interaction.reply({ content: blocker, ephemeral: true });

    const questions = getEffectiveQuestions(typeKey, interaction.guildId);
    if (questions.length === 0) return interaction.reply({ content: botT(interaction, 'apply.noQuestions'), ephemeral: true });
    const modal = new ModalBuilder()
      .setCustomId(`apply_modal_${typeKey}`)
      .setTitle(type.modalTitle);

    const rows = questions.map(q =>
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId(q.id)
          .setLabel(q.label.slice(0, 45))
          .setStyle(TextInputStyle.Short)
          .setRequired(true),
      ),
    );
    modal.addComponents(...rows.slice(0, 5)); // ديسكورد يسمح بحد أقصى 5 حقول بالمودال

    return interaction.showModal(modal);
  }

  if (interaction.isModalSubmit() && id.startsWith('apply_modal_')) {
    const typeKey = id.replace('apply_modal_', '');
    const type    = applyTypes.getApplicableTypes(interaction.guildId)[typeKey];
    if (!type) return interaction.reply({ content: botT(interaction, 'apply.unknownType'), ephemeral: true });

    // فحص أخير لمنع التكرار/التلاعب (لو ضغط زرين بنفس الوقت مثلاً)
    const blocker = checkSubmissionBlockers(interaction.user.id, interaction.guildId, typeKey);
    if (blocker) return interaction.reply({ content: blocker, ephemeral: true });

    const answers = {};
    const questions = getEffectiveQuestions(typeKey, interaction.guildId);
    for (const q of questions) {
      answers[q.id] = interaction.fields.getTextInputValue(q.id);
    }

    const applicationId = createApplication(interaction.user.id, interaction.guildId, typeKey, answers);
    await grantEventAchievement(interaction.user, interaction.guildId, 'first_apply').catch(() => {});

    const embed = buildAdminReviewEmbed(interaction.user, applicationId, type, answers, null, questions, interaction.guildId);
    const buttons = buildReviewButtons(applicationId, false, interaction.guildId);

    const reviewChannelId = getReviewChannelId(interaction.guildId, typeKey);
    const channelLog = interaction.guild.channels.cache.get(reviewChannelId);
    if (channelLog) {
      const logMsg = await channelLog.send({ embeds: [embed], components: [buttons] }).catch(() => null);
      if (logMsg) setApplicationLogMessage(applicationId, channelLog.id, logMsg.id);
    } else {
      console.warn(`⚠️ [Apply] قناة المراجعة غير موجودة لقسم ${typeKey}: ${reviewChannelId}`);
    }

    return interaction.reply({ content: botT(interaction, 'apply.submitted'), ephemeral: true });
  }

  if (interaction.isButton() && (id.startsWith('apply_accept_') || id.startsWith('apply_reject_'))) {
    const decision = id.startsWith('apply_accept_') ? 'accept' : 'reject';
    const applicationId = parseInt(id.replace(decision === 'accept' ? 'apply_accept_' : 'apply_reject_', ''), 10);
    const application = getApplicationById(applicationId, interaction.guild.id);

    if (!canDecideApplicationType(interaction.member, application?.type)) {
      return interaction.reply({ content: botT(interaction, 'apply.reviewersOnly'), ephemeral: true }).catch(() => {});
    }
    if (!application) {
      return interaction.reply({ content: botT(interaction, 'apply.requestNotFound'), ephemeral: true });
    }
    if (application.status !== 'pending') {
      return interaction.reply({ content: botT(interaction, 'apply.alreadyProcessed'), ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    const result = await resolveApplicationDecision(
      interaction.guild, application, decision, interaction.user.id, null, interaction.message,
    );

    if (!result.ok) {
      return interaction.editReply({ content: `❌ ${result.reason}` });
    }

    return interaction.editReply({
      content: decision === 'accept'
        ? botT(interaction, result.roleAssigned ? 'apply.acceptedRoleOk' : 'apply.acceptedRoleMissing', { user: `<@${application.user_id}>` })
        : botT(interaction, 'apply.rejectedUser', { user: `<@${application.user_id}>` }),
    });
  }
}

module.exports = { handleApplyInteraction, resolveApplicationDecision, checkSubmissionBlockers, buildAdminReviewEmbed, buildReviewButtons, getEffectiveQuestions };
