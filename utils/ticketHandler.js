const {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits, AttachmentBuilder,
} = require('discord.js');
const { botT } = require('./botI18n');
const {
  getOpenTicketForUser, countOpenTicketsForUser, reserveTicketSlot, reopenTicketClaim, revertReopenClaim, claimTicketPointsAward, getTicketTranscript, attachTicketChannel, releaseTicketReservation, getTicketById, claimTicket, closeTicket, saveTicketTranscript,
  getTicketStaffMembers, isTicketStaffMember, getTicketDepartment, setTicketDepartment, addTicketSurvey,
  addPoints, queueDashboardNotification,
} = require('./database');
const {
  TICKET_WELCOME_MESSAGE, POINTS_LOG_CHANNEL_ID,
  COLOR_PRIMARY, COLOR_ERROR, COLOR_SUCCESS,
} = require('./config');
const { getConfig } = require('./configResolver');
const { formatTemplate } = require('./welcomeMessages');
const { formatGainedPoints } = require('./bonusManager');
const { checkPointAchievements } = require('./achievements');
const { checkLevelRoles } = require('./levelRoles');
const { checkPromotion } = require('./promotionChecker');
const { applyGuildBranding } = require('./guildBranding');
const { fireTrigger: fireAutomation } = require('./automationEngine');

async function awardTicketClaimPoints(interaction, ticketId, staffUserId) {
  const guildId = interaction.guild.id;
  const points = Number(getConfig(guildId, 'TICKET_CLAIM_POINTS')) || 0;
  if (points <= 0) return;

  const newTotal = addPoints(staffUserId, guildId, points, botT(guildId, 'tk.claimPointsReason', { id: ticketId }), null);

  const pointsLogChannelId = getConfig(guildId, 'POINTS_LOG_CHANNEL_ID') || POINTS_LOG_CHANNEL_ID;
  if (pointsLogChannelId && pointsLogChannelId !== '000000000000000000') {
    const logChannel = interaction.guild.channels.cache.get(pointsLogChannelId);
    if (logChannel) {
      const embed = new EmbedBuilder()
        .setColor(COLOR_SUCCESS)
        .setDescription(botT(guildId, 'tk.claimPointsGained', { user: `<@${staffUserId}>`, points: formatGainedPoints(points, guildId), id: ticketId, balance: newTotal }))
        .setTimestamp();
      applyGuildBranding(embed, guildId, { fallbackColor: COLOR_SUCCESS });
      logChannel.send({ embeds: [embed] }).catch(() => {});
    }
  }

  try {
    const staffMember = interaction.guild.members.cache.get(staffUserId)
      || await interaction.guild.members.fetch(staffUserId).catch(() => null);
    const staffUser = staffMember?.user
      || await interaction.client.users.fetch(staffUserId).catch(() => null);

    if (staffUser) await checkPointAchievements(staffUser, guildId, newTotal);
    if (staffMember) await checkLevelRoles(staffMember, newTotal);

    const eligible = await checkPromotion(interaction.client, staffUserId, guildId, newTotal);
    if (eligible && staffUser) {
      staffUser.send(
        botT(guildId, 'tk.promoEligible', { from: eligible.currentTier, to: eligible.nextTier }),
      ).catch(() => {});
    }
  } catch (err) {
    console.error('[TicketClaimPoints] فشل فحص الإنجازات/الترقية:', err.message);
  }
}

function isTicketStaff(member, ticket = null) {
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  const ticketStaffRoleId = getConfig(member.guild.id, 'TICKET_STAFF_ROLE_ID');
  if (ticketStaffRoleId && member.roles.cache.has(ticketStaffRoleId)) return true;
  if (ticket?.department_id) {
    const department = getTicketDepartment(ticket.department_id, member.guild.id);
    if (department?.staff_role_id && member.roles.cache.has(department.staff_role_id)) return true;
  }
  return isTicketStaffMember(member.guild.id, member.id);
}

async function buildTicketTranscript(channel) {
  let allMessages = [];
  let lastId = null;

  for (let i = 0; i < 5; i++) { // حتى 5 دفعات × 100 = 500 رسالة كحد أقصى
    const batch = await channel.messages.fetch({ limit: 100, ...(lastId ? { before: lastId } : {}) }).catch(() => null);
    if (!batch || batch.size === 0) break;
    allMessages.push(...batch.values());
    lastId = batch.last().id;
    if (batch.size < 100) break;
  }

  allMessages.reverse(); // ترتيب زمني تصاعدي

  const lines = allMessages.map(m => {
    const time = new Date(m.createdTimestamp).toISOString().replace('T', ' ').slice(0, 19);
    const attachments = m.attachments.size > 0 ? ` ${botT(channel.guild?.id, 'tk.attachments', { urls: [...m.attachments.values()].map(a => a.url).join(', ') })}` : '';
    return `[${time}] ${m.author.tag} (${m.author.id}): ${m.content || botT(channel.guild?.id, 'tk.noText')}${attachments}`;
  });

  return `${botT(channel.guild?.id, 'tk.transcriptHeader', { name: channel.name, date: new Date().toISOString() })}\n\n${lines.join('\n')}`;
}

function buildTicketControlButtons(ticketId, { claimed = false, closed = false, ctx = 'ar' } = {}) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ticket_claim_${ticketId}`).setLabel(claimed ? botT(ctx, 'tk.btnClaimed') : botT(ctx, 'tk.btnClaim')).setStyle(ButtonStyle.Primary).setDisabled(claimed || closed),
    new ButtonBuilder().setCustomId(`ticket_close_${ticketId}`).setLabel(botT(ctx, 'tk.btnClose')).setStyle(ButtonStyle.Danger).setDisabled(closed),
  );
  if (claimed && !closed) {
    row.addComponents(
      new ButtonBuilder().setCustomId(`ticket_call_${ticketId}`).setLabel(botT(ctx, 'tk.btnCall')).setStyle(ButtonStyle.Secondary),
    );
  }
  return row;
}

function buildTicketOverwrites({ guild, botUserId, ownerId, staffRoleId }) {
  const access = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory];
  const overwrites = [
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: ownerId, allow: access },
    { id: botUserId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] },
  ];
  if (staffRoleId) overwrites.push({ id: staffRoleId, allow: access });
  for (const staffMember of getTicketStaffMembers(guild.id)) {
    overwrites.push({ id: staffMember.user_id, allow: access });
  }
  return overwrites;
}

async function openTicket(interaction, departmentId = null, opts = {}) {
  const department = departmentId ? getTicketDepartment(departmentId, interaction.guildId) : null;

  const ticketCategoryId = department?.category_id || getConfig(interaction.guildId, 'TICKET_CATEGORY_ID');
  const ticketStaffRoleId = department?.staff_role_id || getConfig(interaction.guildId, 'TICKET_STAFF_ROLE_ID');
  if (!ticketCategoryId) {
    await interaction.reply({ content: botT(interaction, 'tk.systemDisabled'), ephemeral: true });
    return undefined;
  }

  const maxOpen = Math.max(1, Math.floor(Number(getConfig(interaction.guildId, 'TICKET_MAX_OPEN_PER_USER'))) || 1);
  const ticketId = reserveTicketSlot(interaction.guildId, interaction.user.id, maxOpen);
  if (ticketId === null) {
    const existing = getOpenTicketForUser(interaction.user.id, interaction.guildId);
    const where = existing?.channel_id ? `: <#${existing.channel_id}>` : botT(interaction, 'tk.openingNow');
    const content = maxOpen === 1
      ? botT(interaction, 'tk.alreadyOpen', { where })
      : botT(interaction, 'tk.limitReached', { count: countOpenTicketsForUser(interaction.user.id, interaction.guildId), max: maxOpen, where });
    await interaction.reply({ content, ephemeral: true });
    return undefined;
  }

  try {
    await interaction.deferReply({ ephemeral: true });
  } catch (err) {
    releaseTicketReservation(ticketId);
    throw err;
  }

  const category = interaction.guild.channels.cache.get(ticketCategoryId);
  const overwrites = buildTicketOverwrites({ guild: interaction.guild, botUserId: interaction.client.user.id, ownerId: interaction.user.id, staffRoleId: ticketStaffRoleId });

  let channel;
  try {
    channel = await interaction.guild.channels.create({
      name: `ticket-${interaction.user.username}`.slice(0, 90),
      type: ChannelType.GuildText,
      parent: category?.id,
      permissionOverwrites: overwrites,
      topic: `${botT(interaction, 'tk.topic', { tag: interaction.user.tag, id: interaction.user.id })}${department ? botT(interaction, 'tk.topicDept', { name: department.name }) : ''}${opts.topicSuffix || ''}`,
    });
  } catch (err) {
    releaseTicketReservation(ticketId); // لا نترك خانة محجوزة بلا روم
    console.error('[Tickets] فشل إنشاء الروم:', err.message);
    await interaction.editReply({ content: botT(interaction, 'tk.createChannelFailed') });
    return undefined;
  }

  attachTicketChannel(ticketId, channel.id);
  if (department) setTicketDepartment(ticketId, department.id);
  queueDashboardNotification(interaction.guildId, 'new_ticket', botT(interaction.guildId, 'tk.newTicketNotice', { id: ticketId }), botT(interaction, 'tk.openedBy', { tag: interaction.user.tag }), 'info');

  const embed = new EmbedBuilder()
    .setColor(COLOR_PRIMARY)
    .setTitle(`${botT(interaction, 'tk.title', { id: ticketId })}${department ? ` — ${department.emoji || ''} ${department.name}` : ''}`)
    .setDescription(formatTemplate(TICKET_WELCOME_MESSAGE, { user: `${interaction.user}` }))
    .setFooter({ text: botT(interaction, 'tk.openedBy', { tag: interaction.user.tag }) })
    .setTimestamp();
  if (opts.embedExtra?.length) embed.addFields(opts.embedExtra);
  applyGuildBranding(embed, interaction.guildId, { fallbackColor: COLOR_PRIMARY, footer: botT(interaction, 'tk.openedBy', { tag: interaction.user.tag }) });

  await channel.send({ content: ticketStaffRoleId ? `<@&${ticketStaffRoleId}> ${interaction.user}` : `${interaction.user}`, embeds: [embed], components: [buildTicketControlButtons(ticketId, { ctx: interaction })] });

  await interaction.editReply({ content: botT(interaction, 'tk.opened', { channel }) });
  if (interaction.member) fireAutomation(interaction.guild, interaction.member, 'ticket_opened', {});
  return { ticketId, channel };
}

async function claimTicketAction(interaction) {
  const ticketId = parseInt(interaction.customId.replace('ticket_claim_', ''), 10);
  const ticket = getTicketById(ticketId);
  if (!ticket || ticket.guild_id !== interaction.guild.id) {
    return interaction.reply({ content: botT(interaction, 'tk.notFound'), ephemeral: true });
  }

  if (!isTicketStaff(interaction.member, ticket)) {
    return interaction.reply({ content: botT(interaction, 'tk.staffOnlyButton'), ephemeral: true });
  }

  const claimed = claimTicket(ticketId, interaction.user.id);
  if (!claimed) {
    return interaction.reply({ content: botT(interaction, 'tk.alreadyClaimedOrClosed'), ephemeral: true });
  }

  try {
    await interaction.channel.permissionOverwrites.set([
      { id: interaction.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: ticket.user_id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
      { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
      { id: interaction.client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] },
    ]);
  } catch (err) {
    console.error('[Tickets] فشل تحديث خصوصية القناة بعد الاستلام:', err.message);
  }

  await interaction.update({ components: [buildTicketControlButtons(ticketId, { claimed: true, ctx: interaction })] }).catch(() => {});
  await interaction.followUp({
    content: botT(interaction, 'tk.claimedNotice', { staff: interaction.user, owner: `<@${ticket.user_id}>` }),
    ephemeral: false,
  }).catch(() => {});

  const pointsOnClose = getConfig(interaction.guild.id, 'TICKET_CLAIM_POINTS_ON_CLOSE');
  if (!pointsOnClose) {
    await awardTicketClaimPoints(interaction, ticketId, interaction.user.id);
  }
}

async function ticketCallAction(interaction) {
  const ticketId = parseInt(interaction.customId.replace('ticket_call_', ''), 10);
  const ticket = getTicketById(ticketId);
  if (!ticket || ticket.guild_id !== interaction.guild.id) {
    return interaction.reply({ content: botT(interaction, 'tk.notFound'), ephemeral: true });
  }

  const isOwner = interaction.user.id === ticket.user_id;
  const isClaimer = interaction.user.id === ticket.claimed_by;
  if (!isOwner && !isClaimer) {
    return interaction.reply({ content: botT(interaction, 'tk.callOnlyParties'), ephemeral: true });
  }
  if (!ticket.claimed_by) {
    return interaction.reply({ content: botT(interaction, 'tk.callNeedsClaim'), ephemeral: true });
  }

  await interaction.deferReply();

  const category = interaction.channel.parent;
  let voiceChannel;
  try {
    voiceChannel = await interaction.guild.channels.create({
      name: botT(interaction, 'tk.callChannelName', { id: ticketId }),
      type: ChannelType.GuildVoice,
      parent: category?.id,
      permissionOverwrites: [
        { id: interaction.guild.id, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] },
        { id: ticket.user_id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak] },
        { id: ticket.claimed_by, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak] },
        { id: interaction.client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels] },
      ],
    });
  } catch (err) {
    console.error('[Tickets] فشل إنشاء روم المكالمة:', err.message);
    return interaction.editReply({ content: botT(interaction, 'tk.createCallFailed') });
  }

  const joinButton = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel(botT(interaction, 'tk.joinCall')).setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/channels/${interaction.guild.id}/${voiceChannel.id}`),
  );

  await interaction.editReply({
    content: botT(interaction, 'tk.callOpened', { owner: `<@${ticket.user_id}>`, staff: `<@${ticket.claimed_by}>` }),
    components: [joinButton],
  });

  // حذف تلقائي للروم الصوتي لو فضي لمدة دقيقتين
  const checkEmpty = setInterval(() => {
    const ch = interaction.guild.channels.cache.get(voiceChannel.id);
    if (!ch) return clearInterval(checkEmpty);
    if (ch.members.size === 0) {
      clearInterval(checkEmpty);
      ch.delete('Call ended — channel empty').catch(() => {});
    }
  }, 120_000);
}

async function closeTicketAction(interaction) {
  const ticketId = parseInt(interaction.customId.replace('ticket_close_', ''), 10);
  const ticket = getTicketById(ticketId);
  if (!ticket || ticket.guild_id !== interaction.guild.id) {
    return interaction.reply({ content: botT(interaction, 'tk.notFound'), ephemeral: true });
  }

  // صاحب التذكرة أو فريق الدعم يقدر يغلقها
  const isOwner = interaction.user.id === ticket.user_id;
  if (!isOwner && !isTicketStaff(interaction.member, ticket)) {
    return interaction.reply({ content: botT(interaction, 'tk.cannotClose'), ephemeral: true });
  }

  const closed = closeTicket(ticketId, interaction.user.id);
  if (!closed) return interaction.reply({ content: botT(interaction, 'tk.alreadyClosed'), ephemeral: true });

  await interaction.reply({ content: botT(interaction, 'tk.closing', { user: interaction.user }) });

  await finalizeTicketClose({
    guild: interaction.guild, channel: interaction.channel, client: interaction.client,
    ticket, closedByMention: `${interaction.user}`,
  });
}

async function reopenTicket({ guild, client, ticketId, requestedByMention }) {
  const windowDays = Math.floor(Number(getConfig(guild.id, 'TICKET_REOPEN_DAYS')));
  if (!(windowDays > 0)) return { ok: false, reason: 'disabled' };

  const existing = getTicketById(ticketId);
  if (!existing || existing.guild_id !== guild.id) return { ok: false, reason: 'notFound' };
  if (existing.status !== 'closed') return { ok: false, reason: 'notClosed' };

  const department = existing.department_id ? getTicketDepartment(existing.department_id, guild.id) : null;
  const categoryId = department?.category_id || getConfig(guild.id, 'TICKET_CATEGORY_ID');
  const staffRoleId = department?.staff_role_id || getConfig(guild.id, 'TICKET_STAFF_ROLE_ID');
  if (!categoryId) return { ok: false, reason: 'noCategory' };

  const owner = await guild.members.fetch(existing.user_id).catch(() => null);
  if (!owner) return { ok: false, reason: 'ownerLeft' };

  const maxOpen = Math.max(1, Math.floor(Number(getConfig(guild.id, 'TICKET_MAX_OPEN_PER_USER'))) || 1);
  const before = reopenTicketClaim(ticketId, guild.id, maxOpen, windowDays);
  if (!before) {
    const current = getTicketById(ticketId);
    if (!current || current.status !== 'closed') return { ok: false, reason: 'notClosed' }; // سبقنا طرف آخر
    return { ok: false, reason: countOpenTicketsForUser(existing.user_id, guild.id) >= maxOpen ? 'limit' : 'expired' };
  }

  let channel;
  try {
    channel = await guild.channels.create({
      name: `ticket-${owner.user?.username || existing.user_id}`.slice(0, 90),
      type: ChannelType.GuildText,
      parent: guild.channels.cache.get(categoryId)?.id,
      permissionOverwrites: buildTicketOverwrites({ guild, botUserId: client.user.id, ownerId: existing.user_id, staffRoleId }),
      topic: `${botT(guild.id, 'tk.topicReopen', { id: ticketId, user: existing.user_id })}${department ? botT(guild.id, 'tk.topicDept', { name: department.name }) : ''}`,
    });
  } catch (err) {
    revertReopenClaim(before); // نعيدها مغلقة كما كانت
    console.error('[Tickets] فشل إنشاء روم إعادة الفتح:', err.message);
    return { ok: false, reason: 'channelFailed' };
  }

  attachTicketChannel(ticketId, channel.id);

  const embed = new EmbedBuilder()
    .setColor(COLOR_PRIMARY)
    .setTitle(`${botT(guild.id, 'tk.reopenedTitle', { id: ticketId })}${department ? ` — ${department.emoji || ''} ${department.name}` : ''}`)
    .setDescription(botT(guild.id, 'tk.reopenedBody', { user: requestedByMention }))
    .setTimestamp();
  applyGuildBranding(embed, guild.id, { fallbackColor: COLOR_PRIMARY });
  const previous = getTicketTranscript(ticketId);
  const files = previous ? [new AttachmentBuilder(Buffer.from(previous.content, 'utf-8'), { name: `ticket-${ticketId}-previous-transcript.txt` })] : [];
  await channel.send({
    content: staffRoleId ? `<@&${staffRoleId}> <@${existing.user_id}>` : `<@${existing.user_id}>`,
    embeds: [embed], components: [buildTicketControlButtons(ticketId, { ctx: guild.id })], files,
  }).catch((err) => console.error('[Tickets] فشل إرسال رسالة إعادة الفتح:', err.message));

  return { ok: true, channel };
}

async function finalizeTicketClose({ guild, channel, client, ticket, closedByMention, reasonNote = null, deleteDelayMs = 5000 }) {
  const ticketId = ticket.id;

  const pointsOnClose = getConfig(guild.id, 'TICKET_CLAIM_POINTS_ON_CLOSE');
  if (pointsOnClose && ticket.claimed_by && claimTicketPointsAward(ticketId)) {
    await awardTicketClaimPoints({ guild, client }, ticketId, ticket.claimed_by);
  }

  let transcriptFile = null;
  if (channel) {
    try {
      const transcriptText = await buildTicketTranscript(channel);
      saveTicketTranscript(ticketId, guild.id, transcriptText);
      transcriptFile = () => new AttachmentBuilder(Buffer.from(transcriptText, 'utf-8'), { name: `ticket-${ticketId}-transcript.txt` });
    } catch (err) {
      console.error('[TicketTranscript]', err.message);
    }
  }

  const ticketLogChannelId = getConfig(guild.id, 'TICKET_LOG_CHANNEL_ID');
  if (ticketLogChannelId) {
    const logChannel = guild.channels.cache.get(ticketLogChannelId);
    if (logChannel) {
      const embed = new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setTitle(botT(guild.id, 'tk.closedTitle', { id: ticketId }))
        .addFields(
          { name: botT(guild.id, 'tk.fOwner'), value: `<@${ticket.user_id}>`, inline: true },
          { name: botT(guild.id, 'tk.fClosedBy'), value: closedByMention, inline: true },
          { name: botT(guild.id, 'tk.fClaimedBy'), value: ticket.claimed_by ? `<@${ticket.claimed_by}>` : botT(guild.id, 'tk.notClaimed'), inline: true },
          ...(reasonNote ? [{ name: botT(guild.id, 'tk.fReason'), value: reasonNote }] : []),
        )
        .setTimestamp();
      applyGuildBranding(embed, guild.id, { fallbackColor: COLOR_ERROR });
      await logChannel.send({ embeds: [embed], files: transcriptFile ? [transcriptFile()] : [] }).catch(() => {});
    }
  }

  if (transcriptFile) {
    const owner = await client.users.fetch(ticket.user_id).catch(() => null);
    if (owner) {
      owner.send({
        content: `${botT({ guildId: guild.id, user: owner }, 'tk.transcriptDm', { id: ticketId, guild: guild.name })}${reasonNote ? `\nℹ️ ${reasonNote}` : ''}`,
        files: [transcriptFile()],
      }).catch(() => {});

      const surveyRow = new ActionRowBuilder().addComponents(
        [1, 2, 3, 4, 5].map(n => new ButtonBuilder()
          .setCustomId(`ticket_survey_${ticketId}_${n}`)
          .setLabel('⭐'.repeat(n))
          .setStyle(ButtonStyle.Secondary)),
      );
      owner.send({
        content: botT({ guildId: guild.id, user: owner }, 'tk.surveyPrompt', { id: ticketId }),
        components: [surveyRow],
      }).catch(() => {});
    }
  }

  guild.members?.fetch?.(ticket.user_id)?.then(m => fireAutomation(guild, m, 'ticket_closed', {})).catch(() => {});

  if (channel) {
    setTimeout(() => {
      channel.delete('Ticket closed').catch(() => {});
    }, deleteDelayMs);
  }
}

async function handleTicketInteraction(interaction) {
  if (interaction.isStringSelectMenu() && interaction.customId === 'ticket_department_select') {
    const departmentId = parseInt(interaction.values[0], 10);
    return openTicket(interaction, departmentId);
  }

  if (!interaction.isButton()) return;
  const id = interaction.customId;

  if (id.startsWith('ticket_survey_')) {
    const [, , ticketIdStr, ratingStr] = id.split('_');
    const ticketId = parseInt(ticketIdStr, 10);
    const rating = parseInt(ratingStr, 10);
    const ticket = getTicketById(ticketId);
    if (!ticket) return interaction.reply({ content: botT(interaction, 'tk.notInRecords'), ephemeral: true });

    const saved = addTicketSurvey(ticketId, ticket.guild_id, interaction.user.id, rating);
    const content = saved ? botT({ guildId: ticket.guild_id, user: interaction.user }, 'tk.surveyThanks', { stars: '⭐'.repeat(rating) }) : botT({ guildId: ticket.guild_id, user: interaction.user }, 'tk.surveyDuplicate');
    await interaction.update({ content, components: [] }).catch(() => {});
    return;
  }

  if (id === 'ticket_open') return openTicket(interaction);
  if (id.startsWith('ticket_claim_')) return claimTicketAction(interaction);
  if (id.startsWith('ticket_close_')) return closeTicketAction(interaction);
  if (id.startsWith('ticket_call_')) return ticketCallAction(interaction);
}

module.exports = { handleTicketInteraction, buildTicketControlButtons, isTicketStaff, openTicket, finalizeTicketClose, reopenTicket, buildTicketOverwrites };
