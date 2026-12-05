const {
  getPendingModActionRequests, claimModActionRequest, finishModActionRequest, failStaleModActionRequests,
} = require('./database');
const {
  isModerator, isBanModerator, warnUser, timeoutUser, untimeoutUser, kickUser, banUser, unbanUser, describeEscalation,
} = require('./moderation');
const { botT } = require('./botI18n');
const { parseDurationToMs } = require('./timeParser');
const { logError } = require('./errorTracking');

const BATCH_SIZE = 10;
const BAN_ACTIONS = new Set(['ban', 'unban']);
let running = false;

async function processModActionQueue(client) {
  if (running) return;
  running = true;
  try {
    failStaleModActionRequests(2);
    for (const request of getPendingModActionRequests(BATCH_SIZE)) {
      if (!claimModActionRequest(request.id)) continue; // طرف آخر حجزه
      try {
        const outcome = await execute(client, request);
        finishModActionRequest(request.id, outcome.status, outcome.text, outcome.caseNumber ?? null);
      } catch (err) {
        logError('ModActionQueue', err, { requestId: request.id, guildId: request.guild_id, action: request.action });
        finishModActionRequest(request.id, 'failed', botT(request.guild_id, 'tkq.unexpected'));
      }
    }
  } finally {
    running = false;
  }
}

async function execute(client, request) {
  const guild = await client.guilds.fetch(request.guild_id).catch(() => null);
  if (!guild) return { status: 'failed', text: botT(request.guild_id, 'tkq.guildUnavailable') };

  const actorMember = await guild.members.fetch(request.actor_id).catch(() => null);
  if (!actorMember) return { status: 'denied', text: botT(request.guild_id, 'tkq.actorNotMember') };
  const allowed = BAN_ACTIONS.has(request.action) ? isBanModerator(actorMember) : isModerator(actorMember);
  if (!allowed) return { status: 'denied', text: botT(request.guild_id, 'maq.noPermission') };

  if (request.target_user_id === request.actor_id) return { status: 'failed', text: botT(request.guild_id, 'maq.cannotSelf') };

  const target = await client.users.fetch(request.target_user_id).catch(() => null);
  if (!target) return { status: 'failed', text: botT(request.guild_id, 'maq.targetNotFound') };
  if (request.action === 'warn' && target.bot) return { status: 'failed', text: botT(request.guild_id, 'maq.cannotWarnBot') };

  const actor = actorMember.user;
  const reason = request.reason || botT(request.guild_id, 'mod.reasonUnspecified');
  let result;
  switch (request.action) {
    case 'warn':
      result = await warnUser(guild, target, actor, reason);
      if (result.ok) return { status: 'done', text: `Case #${result.caseNumber} — ${result.count}${describeEscalation(result.escalation, request.guild_id).replace(/\n/g, ' ')}`, caseNumber: result.caseNumber };
      break;
    case 'timeout':
      result = await timeoutUser(guild, target, actor, request.duration_input || '', reason);
      break;
    case 'untimeout':
      result = await untimeoutUser(guild, target, actor, reason);
      break;
    case 'kick':
      result = await kickUser(guild, target, actor, reason);
      break;
    case 'ban': {
      let durationMs = null;
      if (request.duration_input) {
        durationMs = parseDurationToMs(request.duration_input);
        if (!durationMs) return { status: 'failed', text: botT(request.guild_id, 'maq.badDuration') };
      }
      result = await banUser(guild, target, actor, reason, request.delete_days || 0, durationMs);
      break;
    }
    case 'unban':
      result = await unbanUser(guild, request.target_user_id, actor, reason);
      break;
    default:
      return { status: 'failed', text: botT(request.guild_id, 'tkq.unknownAction') };
  }
  return result.ok
    ? { status: 'done', text: `Case #${result.caseNumber}`, caseNumber: result.caseNumber }
    : { status: 'failed', text: result.error };
}

module.exports = { processModActionQueue };
