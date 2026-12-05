const { db }        = require('../database');
const { MESSAGES_PER_POINT, ALLOWED_ROLE_IDS } = require('../config');
const { calculateGainedPoints } = require('../bonusManager');
const { getConfig } = require('../configResolver');

const stmtEnsure = db.prepare(
  'INSERT OR IGNORE INTO users (user_id, guild_id) VALUES (?, ?)'
);
const stmtGetCount = db.prepare(
  'SELECT message_count FROM users WHERE user_id = ? AND guild_id = ?'
);
const stmtBump = db.prepare(
  'UPDATE users SET message_count = ?, points = points + ? WHERE user_id = ? AND guild_id = ?'
);
const stmtLogHistory = db.prepare(
  `INSERT INTO point_history (user_id, guild_id, delta, reason, by_user_id)
   VALUES (?, ?, ?, ?, NULL)`
);

function memberHasTrackedRole(member) {
  if (!member) return false;
  const allowedRoleIds = (member.guild?.id ? getConfig(member.guild.id, 'ALLOWED_ROLE_IDS') : null) || ALLOWED_ROLE_IDS || [];
  if (allowedRoleIds.length === 0) return true;
  return member.roles.cache.some(r => allowedRoleIds.includes(r.id));
}

function processMessage(userId, guildId, source = 'live') {
  stmtEnsure.run(userId, guildId);

  const before   = stmtGetCount.get(userId, guildId);
  const oldCount = before ? before.message_count : 0;
  const newCount = oldCount + 1;

  const oldPoints = Math.floor(oldCount / MESSAGES_PER_POINT);
  const newPoints = Math.floor(newCount / MESSAGES_PER_POINT);
  const earned    = newPoints > oldPoints ? 1 : 0;
  const gained    = calculateGainedPoints(earned, guildId);

  stmtBump.run(newCount, gained.total, userId, guildId);

  if (earned) {
    const reason = source === 'recovery'
      ? 'رسائل تلقائي — استرداد'
      : 'رسائل تلقائي';
    stmtLogHistory.run(userId, guildId, gained.total, reason);
  }

  return earned === 1;
}

function resolveTrackingGuild(client) {
  for (const guild of client.guilds.cache.values()) {
    const trackingChannelIds = getConfig(guild.id, 'TRACKING_CHANNEL_IDS');
    if (trackingChannelIds.some(id => guild.channels.cache.has(id))) return guild;
  }
  return null;
}

module.exports = { processMessage, memberHasTrackedRole, resolveTrackingGuild };
