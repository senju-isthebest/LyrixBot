const { ActivityType } = require('discord.js');
const { getStatusRotation, getTicketStats } = require('./database');

const ACTIVITY_TYPE_MAP = {
  playing: ActivityType.Playing,
  watching: ActivityType.Watching,
  listening: ActivityType.Listening,
  competing: ActivityType.Competing,
};

let rotationIndex = 0;

function formatStatusText(text, { totalMembers, totalOpenTickets }) {
  return text
    .replace('{members}', totalMembers)
    .replace('{tickets}', totalOpenTickets);
}

function rotateBotStatus(client) {
  const guilds = [...client.guilds.cache.values()];
  if (guilds.length === 0) return;

  const allEntries = [];
  for (const guild of guilds) {
    allEntries.push(...getStatusRotation(guild.id));
  }
  if (allEntries.length === 0) return;

  const totalMembers = guilds.reduce((sum, g) => sum + (g.memberCount || 0), 0);
  const totalOpenTickets = guilds.reduce((sum, g) => sum + (getTicketStats(g.id).open || 0), 0);

  const entry = allEntries[rotationIndex % allEntries.length];
  rotationIndex++;

  client.user.setActivity(formatStatusText(entry.text, { totalMembers, totalOpenTickets }), {
    type: ACTIVITY_TYPE_MAP[entry.type] || ActivityType.Watching,
  });
}

module.exports = { rotateBotStatus };
