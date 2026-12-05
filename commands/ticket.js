const { SlashCommandBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { getTicketByChannel, getTicketById, setTicketPriority, TICKET_PRIORITIES } = require('../utils/database');
const { isTicketStaff, reopenTicket } = require('../utils/ticketHandler');

const PRIORITY_LABEL = { low: '🟢 منخفضة', normal: '⚪ عادية', high: '🟠 عالية', urgent: '🔴 عاجلة' };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('🎫 إدارة التذكرة (لطاقم التذاكر)')
    .setDMPermission(false)
    .addSubcommand(sc => sc
      .setName('priority')
      .setDescription('ضبط أولوية هذي التذكرة (داخل روم التذكرة)')
      .addStringOption(o => o.setName('level').setDescription('الأولوية').setRequired(true)
        .addChoices(...TICKET_PRIORITIES.map(p => ({ name: PRIORITY_LABEL[p], value: p })))))
    .addSubcommand(sc => sc
      .setName('add')
      .setDescription('إضافة عضو لهذي التذكرة (داخل روم التذكرة)')
      .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('remove')
      .setDescription('إزالة عضو أضفته لهذي التذكرة (داخل روم التذكرة)')
      .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('reopen')
      .setDescription('إعادة فتح تذكرة مغلقة (بروم جديد)')
      .addIntegerOption(o => o.setName('id').setDescription('رقم التذكرة').setMinValue(1).setRequired(true))),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    const sub = interaction.options.getSubcommand();
    const deny = (content) => interaction.reply({ content, ephemeral: true });

    if (sub === 'reopen') {
      const ticketId = interaction.options.getInteger('id');
      const ticket = getTicketById(ticketId);
      if (!ticket || ticket.guild_id !== interaction.guildId) return deny(t('tkc.reopen.notFound'));
      if (!isTicketStaff(interaction.member, ticket)) return deny(t('tkc.staffOnly'));

      await interaction.deferReply({ ephemeral: true });
      const result = await reopenTicket({ guild: interaction.guild, client: interaction.client, ticketId, requestedByMention: `${interaction.user}` });
      return interaction.editReply({ content: result.ok ? t('tkc.reopened', { id: ticketId, channel: result.channel }) : t(`tkc.reopen.${result.reason}`) !== `tkc.reopen.${result.reason}` ? t(`tkc.reopen.${result.reason}`) : t('tkc.reopen.failed') });
    }

    const ticket = getTicketByChannel(interaction.channelId, interaction.guildId);
    if (!ticket) return deny(t('tkc.insideTicketOnly'));
    if (!isTicketStaff(interaction.member, ticket)) return deny(t('tkc.staffOnly'));
    if (ticket.status === 'closed') return deny(t('tkc.isClosed'));

    if (sub === 'priority') {
      const level = interaction.options.getString('level');
      if (!setTicketPriority(ticket.id, interaction.guildId, level)) return deny(t('tkc.priorityFailed'));
      await interaction.reply({ content: t('tkc.priorityChanged', { id: ticket.id, level: t(`tkc.prio.${level}`), user: interaction.user }) });
      return undefined;
    }

    const target = interaction.options.getUser('member');
    if (sub === 'add') {
      if (target.bot) return deny(t('tkc.cannotAddBot'));
      const member = await interaction.guild.members.fetch(target.id).catch(() => null);
      if (!member) return deny(t('tkc.notInServer'));
      await interaction.channel.permissionOverwrites.edit(target.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
      await interaction.reply({ content: t('tkc.userAdded', { user: target, by: interaction.user }), allowedMentions: { users: [target.id] } });
      return undefined;
    }

    // remove
    if (target.id === ticket.user_id) return deny(t('tkc.cannotRemoveOwner'));
    if (target.id === interaction.client.user.id) return deny(t('tkc.cannotRemoveBot'));
    await interaction.channel.permissionOverwrites.delete(target.id);
    await interaction.reply({ content: t('tkc.userRemoved', { user: target, by: interaction.user }), allowedMentions: { parse: [] } });
    return undefined;
  },
};
