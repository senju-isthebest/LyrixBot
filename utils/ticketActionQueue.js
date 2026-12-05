const {
  getPendingTicketActionRequests, claimTicketActionRequest, finishTicketActionRequest, failStaleTicketActionRequests, getTicketById,
} = require('./database');
const { botT } = require('./botI18n');
const { isTicketStaff, reopenTicket } = require('./ticketHandler');
const { logError } = require('./errorTracking');

const BATCH_SIZE = 10;
const REASON_KEYS = new Set(['disabled', 'notFound', 'notClosed', 'expired', 'limit', 'ownerLeft', 'noCategory', 'channelFailed']);
let running = false;

async function processTicketActionQueue(client) {
  if (running) return;
  running = true;
  try {
    failStaleTicketActionRequests(2);
    for (const request of getPendingTicketActionRequests(BATCH_SIZE)) {
      if (!claimTicketActionRequest(request.id)) continue;
      try {
        const outcome = await execute(client, request);
        finishTicketActionRequest(request.id, outcome.status, outcome.text);
      } catch (err) {
        logError('TicketActionQueue', err, { requestId: request.id, guildId: request.guild_id, action: request.action });
        finishTicketActionRequest(request.id, 'failed', botT(request.guild_id, 'tkq.unexpected'));
      }
    }
  } finally {
    running = false;
  }
}

async function execute(client, request) {
  if (request.action !== 'reopen') return { status: 'failed', text: botT(request.guild_id, 'tkq.unknownAction') };
  const guild = await client.guilds.fetch(request.guild_id).catch(() => null);
  if (!guild) return { status: 'failed', text: botT(request.guild_id, 'tkq.guildUnavailable') };

  const ticket = getTicketById(request.ticket_id);
  if (!ticket || ticket.guild_id !== request.guild_id) return { status: 'failed', text: botT(request.guild_id, 'tkq.reason.notFound') };

  const actorMember = await guild.members.fetch(request.actor_id).catch(() => null);
  if (!actorMember) return { status: 'denied', text: botT(request.guild_id, 'tkq.actorNotMember') };
  if (!isTicketStaff(actorMember, ticket)) return { status: 'denied', text: botT(request.guild_id, 'tkq.noPermission') };

  const result = await reopenTicket({ guild, client, ticketId: ticket.id, requestedByMention: `<@${request.actor_id}> (${botT(request.guild_id, 'tkq.dashboardLabel')})` });
  return result.ok
    ? { status: 'done', text: botT(request.guild_id, 'tkq.reopened', { id: ticket.id }) }
    : { status: 'failed', text: botT(request.guild_id, REASON_KEYS.has(result.reason) ? `tkq.reason.${result.reason}` : 'tkq.reopenFailed') };
}

module.exports = { processTicketActionQueue };
