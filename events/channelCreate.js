const { AuditLogEvent } = require('discord.js');
const { logEvent } = require('../utils/auditLogger');

module.exports = {
  name: 'channelCreate',

  async execute(channel) {
    if (!channel.guild) return;
    try {
      const logs = await channel.guild.fetchAuditLogs({ type: AuditLogEvent.ChannelCreate, limit: 1 }).catch(() => null);
      const entry = logs?.entries?.first();
      const executor = entry?.executor;

      logEvent(channel.guild, 'channel_create', {
        actorId: executor?.id,
        targetId: channel.id,
        description: `تم إنشاء القناة **#${channel.name}** (${channel.type})`,
        fields: executor ? [{ name: 'بواسطة', value: `<@${executor.id}>`, inline: true }] : [],
      });
    } catch (err) {
      console.error('[AuditLog:channelCreate]', err.message);
    }
  },
};
