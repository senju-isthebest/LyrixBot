const {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { botT } = require('./botI18n');
const {
  getSuggestion, voteSuggestion, getSuggestionVoteCounts, setSuggestionStatus, setSuggestionThread, addNotification,
} = require('./database');
const { requireApplicationReviewer } = require('./checkAdminUser');
const { sendIfEnabled } = require('./dmSettings');
const { COLOR_PRIMARY, COLOR_SUCCESS, COLOR_ERROR, COLOR_ORANGE } = require('./config');
const { applyGuildBranding } = require('./guildBranding');

const STATUS_META = {
  pending:     { color: COLOR_PRIMARY, hasDm: false },
  considering: { color: COLOR_ORANGE,  hasDm: true },
  approved:    { color: COLOR_SUCCESS, hasDm: true },
  denied:      { color: COLOR_ERROR,   hasDm: true },
  implemented: { color: COLOR_SUCCESS, hasDm: true },
};
const statusLabel = (ctx, status) => botT(ctx, `sugg.status.${STATUS_META[status] ? status : 'pending'}.label`);
const statusDm = (ctx, status) => (STATUS_META[status]?.hasDm ? botT(ctx, `sugg.status.${status}.dm`) : null);

function buildSuggestionButtons(suggestionId, counts, disabled = false, ctx = 'ar') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`sugg_up_${suggestionId}`).setLabel(`👍 ${counts.up}`).setStyle(ButtonStyle.Secondary).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`sugg_down_${suggestionId}`).setLabel(`👎 ${counts.down}`).setStyle(ButtonStyle.Secondary).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`sugg_consider_${suggestionId}`).setLabel(botT(ctx, 'sugg.btnConsider')).setStyle(ButtonStyle.Secondary).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`sugg_approve_${suggestionId}`).setLabel(botT(ctx, 'sugg.btnApprove')).setStyle(ButtonStyle.Success).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`sugg_deny_${suggestionId}`).setLabel(botT(ctx, 'sugg.btnDeny')).setStyle(ButtonStyle.Danger).setDisabled(disabled),
  );
}

function buildSuggestionEmbed(suggestion, author, counts, statusOverride = null) {
  const status = statusOverride || suggestion.status;
  const statusKey = STATUS_META[status] ? status : 'pending';
  const meta = STATUS_META[statusKey];
  const embed = new EmbedBuilder()
    .setAuthor({ name: author?.username || botT(suggestion.guild_id, 'sugg.userFallback', { id: suggestion.user_id }), iconURL: author?.displayAvatarURL?.({ dynamic: true }) })
    .setTitle(botT(suggestion.guild_id, 'sugg.title', { id: suggestion.id }))
    .setDescription(suggestion.content)
    .addFields(
      { name: botT(suggestion.guild_id, 'sugg.fFor'), value: `${counts.up}`, inline: true },
      { name: botT(suggestion.guild_id, 'sugg.fAgainst'), value: `${counts.down}`, inline: true },
      { name: botT(suggestion.guild_id, 'sugg.fStatus'), value: statusLabel(suggestion.guild_id, statusKey), inline: true },
    )
    .setTimestamp();
  applyGuildBranding(embed, suggestion.guild_id, { fallbackColor: meta.color });

  if (status !== 'pending') {
    embed.addFields({ name: botT(suggestion.guild_id, 'sugg.fBy'), value: `<@${suggestion.reviewed_by}>` });
    if (suggestion.review_reason) embed.addFields({ name: botT(suggestion.guild_id, 'sugg.fReason'), value: suggestion.review_reason });
  }

  return embed;
}

function buildReasonModal(action, suggestionId, ctx = 'ar') {
  const modal = new ModalBuilder()
    .setCustomId(`sugg_modal_${action}_${suggestionId}`)
    .setTitle(botT(ctx, action === 'approve' ? 'sugg.modalApprove' : action === 'deny' ? 'sugg.modalDeny' : 'sugg.modalConsider'));

  const input = new TextInputBuilder()
    .setCustomId('reason')
    .setLabel(botT(ctx, 'sugg.modalReasonLabel'))
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(500);

  modal.addComponents(new ActionRowBuilder().addComponents(input));
  return modal;
}

async function createSuggestionThread(message, suggestionId) {
  try {
    const thread = await message.startThread({
      name: botT(message.guildId, 'sugg.threadName', { id: suggestionId }),
      autoArchiveDuration: 1440, // يوم واحد
    });
    setSuggestionThread(suggestionId, thread.id);
  } catch (err) {
    console.error('[Suggestions] فشل إنشاء ثريد النقاش:', err.message);
  }
}

async function applyStatusChange(interaction, suggestionId, status, reason) {
  const suggestion = getSuggestion(suggestionId, interaction.guild.id);
  if (!suggestion) return interaction.reply({ content: botT(interaction, 'sugg.gone'), ephemeral: true });

  if (['approved', 'denied', 'implemented'].includes(suggestion.status)) {
    return interaction.reply({ content: botT(interaction, 'sugg.finalAlready'), ephemeral: true });
  }

  const changed = setSuggestionStatus(suggestionId, status, interaction.user.id, reason || null, ['pending', 'considering'], interaction.guild.id);
  if (!changed) return interaction.reply({ content: botT(interaction, 'sugg.processedByOther'), ephemeral: true });

  const counts = getSuggestionVoteCounts(suggestionId);
  const author = await interaction.client.users.fetch(suggestion.user_id).catch(() => null);
  const updated = { ...suggestion, status, reviewed_by: interaction.user.id, review_reason: reason || null };
  const embed = buildSuggestionEmbed(updated, author, counts);
  const finalState = ['approved', 'denied', 'implemented'].includes(status);
  const buttons = buildSuggestionButtons(suggestionId, counts, finalState, interaction);

  // نحدّث رسالة الاقتراح الأصلية (وليس رسالة الـ Modal الحالية)
  const channel = interaction.guild.channels.cache.get(suggestion.channel_id);
  const targetMessage = channel ? await channel.messages.fetch(suggestion.message_id).catch(() => null) : null;
  if (targetMessage) await targetMessage.edit({ embeds: [embed], components: [buttons] }).catch(() => {});

  await interaction.reply({ content: botT(interaction, 'sugg.updated', { status: statusLabel(interaction, status) }), ephemeral: true }).catch(() => {});

  const meta = STATUS_META[status];
  addNotification(interaction.guildId, suggestion.user_id, statusDm(interaction, status) || statusLabel(interaction, status), suggestion.content.slice(0, 100),
    status === 'denied' ? 'error' : 'success');

  if (author) {
    const dmEmbed = new EmbedBuilder()
      .setTitle(statusDm(interaction, status) || statusLabel(interaction, status))
      .setDescription(suggestion.content);
    applyGuildBranding(dmEmbed, interaction.guildId, { fallbackColor: meta.color });
    if (reason) dmEmbed.addFields({ name: botT(interaction, 'sugg.fReason'), value: reason });
    await sendIfEnabled(author, interaction.guildId, { embeds: [dmEmbed] });
  }

  // رسالة تنبيه بالثريد لو موجود
  if (suggestion.thread_id) {
    const thread = interaction.guild.channels.cache.get(suggestion.thread_id);
    if (thread) thread.send({ content: `${botT(interaction, 'sugg.threadUpdate', { status: statusLabel(interaction, status), user: interaction.user })}${reason ? `\n${botT(interaction, 'sugg.threadReason', { reason })}` : ''}` }).catch(() => {});
  }
}

async function handleSuggestionInteraction(interaction) {
  const id = interaction.customId;

  if (interaction.isModalSubmit() && id.startsWith('sugg_modal_')) {
    if (!await requireApplicationReviewer(interaction)) return;
    const parts = id.split('_'); // sugg_modal_<action>_<id>
    const action = parts[2];
    const suggestionId = parseInt(parts[3], 10);
    const reason = interaction.fields.getTextInputValue('reason')?.trim() || null;
    const statusMap = { approve: 'approved', deny: 'denied', consider: 'considering' };
    return applyStatusChange(interaction, suggestionId, statusMap[action], reason);
  }

  if (!interaction.isButton()) return;

  const isVote = id.startsWith('sugg_up_') || id.startsWith('sugg_down_');
  const isDecisionButton = id.startsWith('sugg_approve_') || id.startsWith('sugg_deny_') || id.startsWith('sugg_consider_');
  if (!isVote && !isDecisionButton) return;

  const suggestionId = parseInt(id.split('_')[2], 10);
  const suggestion = getSuggestion(suggestionId, interaction.guild.id);
  if (!suggestion) return interaction.reply({ content: botT(interaction, 'sugg.gone'), ephemeral: true });

  if (isVote) {
    if (['approved', 'denied', 'implemented'].includes(suggestion.status)) {
      return interaction.reply({ content: botT(interaction, 'sugg.cannotVote'), ephemeral: true });
    }
    const vote = id.startsWith('sugg_up_') ? 'up' : 'down';
    const counts = voteSuggestion(suggestionId, interaction.user.id, vote);

    const author = await interaction.client.users.fetch(suggestion.user_id).catch(() => null);
    const embed = buildSuggestionEmbed(suggestion, author, counts);
    const buttons = buildSuggestionButtons(suggestionId, counts, false, interaction);
    await interaction.update({ embeds: [embed], components: [buttons] }).catch(() => {});
    return;
  }

  if (isDecisionButton) {
    if (!await requireApplicationReviewer(interaction)) return;
    if (['approved', 'denied', 'implemented'].includes(suggestion.status)) {
      return interaction.reply({ content: botT(interaction, 'sugg.alreadyProcessed'), ephemeral: true });
    }

    const action = id.startsWith('sugg_approve_') ? 'approve' : id.startsWith('sugg_deny_') ? 'deny' : 'consider';
    const modal = buildReasonModal(action, suggestionId, interaction);
    return interaction.showModal(modal);
  }
}

module.exports = {
  handleSuggestionInteraction, buildSuggestionButtons, buildSuggestionEmbed,
  createSuggestionThread, applyStatusChange, STATUS_META, statusLabel,
};
