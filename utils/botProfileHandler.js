const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { OWNER_IDS, COLOR_SUCCESS, COLOR_ERROR } = require('./config');
const { logError } = require('./errorTracking');
const { applyGuildBranding } = require('./guildBranding');
const {
  getBotProfileRequest, claimBotProfileRequest, rejectBotProfileRequest,
  reclaimFailedBotProfileRequest, finalizeBotProfileRequest,
  closeTicket, logServerEvent, setGuildBotProfile,
} = require('./database');

async function executeBotProfileChange(request, client) {
  if (request.field.startsWith('guild_')) {
    setGuildBotProfile(request.guild_id, request.field, request.new_value, request.resolved_by);
  } else if (request.field === 'username') {
    await client.user.setUsername(request.new_value);
  } else if (request.field === 'avatar') {
    await client.user.setAvatar(request.new_value);
  } else if (request.field === 'banner') {
    await client.user.setBanner(request.new_value);
  }
}

function retryButtonRow(requestId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`botprofile_retry_${requestId}`).setLabel('🔁 إعادة المحاولة').setStyle(ButtonStyle.Primary),
  );
}

async function handleBotProfileButton(interaction) {
  const isApprove = interaction.customId.startsWith('botprofile_approve_');
  const isReject = interaction.customId.startsWith('botprofile_reject_');
  const isRetry = interaction.customId.startsWith('botprofile_retry_');
  if (!isApprove && !isReject && !isRetry) return;

  if (!OWNER_IDS.includes(interaction.user.id)) {
    return interaction.reply({ content: '⛔ هذا القرار محصور بحساب الأونر فقط.', ephemeral: true });
  }

  const requestId = parseInt(interaction.customId.split('_').pop(), 10);
  const request = getBotProfileRequest(requestId);
  if (!request) {
    return interaction.reply({ content: '⚠️ الطلب غير موجود.', ephemeral: true });
  }

  if (isReject) {
    if (request.status !== 'pending') {
      return interaction.reply({ content: '⚠️ هذا الطلب انحلّ مسبقاً — ما تقدر ترفض طلب غير معلّق.', ephemeral: true });
    }
    await interaction.deferUpdate();
    if (!rejectBotProfileRequest(requestId, interaction.user.id)) {
      return interaction.followUp({ content: '⚠️ تم حسم هذا الطلب للتو من حساب أونر آخر.', ephemeral: true });
    }
    logServerEvent(request.guild_id, 'dashboard_action', interaction.user.id, request.requested_by, {
      action: 'bot_profile_change_rejected', field: request.field,
    });
    const resultEmbed = new EmbedBuilder().setColor(COLOR_ERROR).setTitle('❌ تم رفض الطلب')
      .setDescription(`تم الرفض بواسطة <@${interaction.user.id}>.`);
    applyGuildBranding(resultEmbed, request.guild_id, { fallbackColor: COLOR_ERROR });
    await interaction.editReply({ embeds: [resultEmbed], components: [] }).catch(() => {});
    closeTicket(request.ticket_id, interaction.user.id);
    setTimeout(() => interaction.channel?.delete().catch(() => {}), 10_000);
    return;
  }

  if (isApprove) {
    if (request.status !== 'pending') {
      return interaction.reply({ content: '⚠️ هذا الطلب انحلّ مسبقاً — استخدم زر إعادة المحاولة لو فشل التنفيذ.', ephemeral: true });
    }
    await interaction.deferUpdate();
    if (!claimBotProfileRequest(requestId, interaction.user.id)) {
      return interaction.followUp({ content: '⚠️ تم حسم هذا الطلب للتو من حساب أونر آخر.', ephemeral: true });
    }
  } else {
    // isRetry
    if (request.status !== 'failed') {
      return interaction.reply({ content: '⚠️ إعادة المحاولة متاحة فقط للطلبات اللي فشل تنفيذها.', ephemeral: true });
    }
    await interaction.deferUpdate();
    if (!reclaimFailedBotProfileRequest(requestId)) {
      return interaction.followUp({ content: '⚠️ في محاولة ثانية جارية بالفعل لهذا الطلب.', ephemeral: true });
    }
  }

  let resultEmbed;
  let succeeded = false;
  try {
    await executeBotProfileChange({ ...request, resolved_by: interaction.user.id }, interaction.client);
    succeeded = true;
  } catch (err) {
    const errorId = logError('BotProfileHandler', err, { requestId, guildId: request.guild_id, field: request.field });
    finalizeBotProfileRequest(requestId, false, err.message);
    resultEmbed = new EmbedBuilder()
      .setColor(COLOR_ERROR)
      .setTitle('⚠️ فشل التنفيذ — الطلب لم يُعتمد بعد')
      .setDescription(`السبب: ${err.message}\n(رمز: \`${errorId}\`)\n\nهذا يصير غالباً لو ديسكورد قيّد عدد مرات تغيير الاسم (مرتين بالساعة كحد أقصى). اضغط "إعادة المحاولة" بعد فترة.`);
    applyGuildBranding(resultEmbed, request.guild_id, { fallbackColor: COLOR_ERROR });
    return interaction.editReply({ embeds: [resultEmbed], components: [retryButtonRow(requestId)] }).catch(() => {});
  }

  if (succeeded) {
    finalizeBotProfileRequest(requestId, true);
    logServerEvent(request.guild_id, 'dashboard_action', interaction.user.id, request.requested_by, {
      action: 'bot_profile_change_approved', field: request.field,
    });
    resultEmbed = new EmbedBuilder()
      .setColor(COLOR_SUCCESS)
      .setTitle('✅ تم تنفيذ التعديل')
      .setDescription(`تمت الموافقة بواسطة <@${interaction.user.id}> — تم حفظ هوية العرض لهذا السيرفر.`);
    applyGuildBranding(resultEmbed, request.guild_id, { fallbackColor: COLOR_SUCCESS });
    await interaction.editReply({ embeds: [resultEmbed], components: [] }).catch(() => {});
    closeTicket(request.ticket_id, interaction.user.id);
    setTimeout(() => interaction.channel?.delete().catch(() => {}), 10_000);
  }
}

module.exports = { handleBotProfileButton };
