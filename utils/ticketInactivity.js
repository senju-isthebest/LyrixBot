const {
  touchTicketActivity, getTicketsInactiveSince, claimInactivityWarning, releaseInactivityWarning,
  getTicketsDueForAutoClose, closeTicket, getTicketByChannel, markTicketFirstResponse,
} = require('./database');
const { getConfig } = require('./configResolver');
const { finalizeTicketClose, isTicketStaff } = require('./ticketHandler');
const { logError } = require('./errorTracking');

const DEFAULT_GRACE_HOURS = 24;

const positiveInt = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };

function recordTicketActivity(message) {
  try {
    if (!message || message.author?.bot || !message.guild || !message.channel?.id) return;
    const changed = touchTicketActivity(message.channel.id);
    if (changed && message.member) {
      const ticket = getTicketByChannel(message.channel.id, message.guild.id);
      if (ticket && !ticket.first_response_at && ticket.user_id !== message.author.id && isTicketStaff(message.member, ticket)) {
        markTicketFirstResponse(ticket.id);
      }
    }
  } catch (err) {
    logError('TicketActivity', err, { channelId: message?.channel?.id });
  }
}

async function resolveChannel(guild, channelId) {
  return guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
}

async function checkInactiveTickets(client, { deleteDelayMs } = {}) {
  for (const guild of client.guilds.cache.values()) {
    const hours = positiveInt(getConfig(guild.id, 'TICKET_AUTO_CLOSE_HOURS'));
    if (!hours) continue;
    const graceHours = positiveInt(getConfig(guild.id, 'TICKET_AUTO_CLOSE_GRACE_HOURS')) || DEFAULT_GRACE_HOURS;

    try {
      await closeDueTickets(client, guild, graceHours, deleteDelayMs);
      await warnInactiveTickets(client, guild, hours, graceHours);
    } catch (err) {
      logError('TicketInactivityGuild', err, { guildId: guild.id }); // سيرفر واحد لا يوقف البقية
    }
  }
}

async function warnInactiveTickets(client, guild, hours, graceHours) {
  for (const ticket of getTicketsInactiveSince(guild.id, hours)) {
    try {
      const channel = await resolveChannel(guild, ticket.channel_id);
      if (!channel) { closeTicket(ticket.id, client.user.id); continue; } // القناة حُذفت يدوياً: نغلق السجل فقط
      if (!claimInactivityWarning(ticket.id)) continue;                     // سبقنا حجز آخر
      try {
        await channel.send({
          content: `⏳ <@${ticket.user_id}> هذي التذكرة بلا نشاط منذ ${hours} ساعة، وستُغلق تلقائياً بعد ${graceHours} ساعة لو ما وصل رد. اكتب أي رسالة لإبقائها مفتوحة.`,
          allowedMentions: { users: [ticket.user_id] },
        });
      } catch (err) {
        releaseInactivityWarning(ticket.id);
        throw err;
      }
    } catch (err) {
      logError('TicketInactivityWarn', err, { guildId: guild.id, ticketId: ticket.id });
    }
  }
}

async function closeDueTickets(client, guild, graceHours, deleteDelayMs) {
  for (const ticket of getTicketsDueForAutoClose(guild.id, graceHours)) {
    try {
      if (!closeTicket(ticket.id, client.user.id)) continue; // أُغلقت يدوياً قبلنا
      const channel = await resolveChannel(guild, ticket.channel_id);
      await finalizeTicketClose({
        guild, channel, client, ticket,
        closedByMention: `${client.user}`,
        reasonNote: 'أُغلقت تلقائياً بسبب عدم النشاط',
        ...(deleteDelayMs !== undefined ? { deleteDelayMs } : {}),
      });
      if (channel) {
        await channel.send({ content: '🔒 أُغلقت هذي التذكرة تلقائياً بسبب عدم النشاط. نسخة المحادثة أُرسلت لصاحبها.' }).catch(() => {});
      }
    } catch (err) {
      logError('TicketAutoClose', err, { guildId: guild.id, ticketId: ticket.id });
    }
  }
}

module.exports = { checkInactiveTickets, recordTicketActivity };
