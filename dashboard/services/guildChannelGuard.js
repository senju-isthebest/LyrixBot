'use strict';

async function isChannelInGuild(discordApi, guildId, channelId) {
  if (!guildId || !channelId) return false;
  const channels = await discordApi.getGuildChannels(guildId);
  return Array.isArray(channels) && channels.some((c) => c && String(c.id) === String(channelId));
}

module.exports = { isChannelInGuild };
