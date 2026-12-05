const tDB                                      = require('./trackingDB');
const { processMessage, memberHasTrackedRole } = require('./pointsEngine');
const { getConfig }                            = require('../configResolver');

function handleLiveMessage(message) {
  if (message.author.bot) return { counted: false, earned: false };

  if (!getConfig(message.guild.id, 'TRACKING_CHANNEL_IDS').includes(message.channel.id))
    return { counted: false, earned: false };

  const lastOnline = tDB.getLastOnline();
  if (lastOnline && message.createdTimestamp <= lastOnline)
    return { counted: false, earned: false };

  if (tDB.isCounted(message.id)) return { counted: false, earned: false };

  if (!memberHasTrackedRole(message.member)) return { counted: false, earned: false };

  const earned = processMessage(message.author.id, message.guild.id, 'live');
  tDB.markCounted(message.id);

  return { counted: true, earned };
}

module.exports = { handleLiveMessage };
