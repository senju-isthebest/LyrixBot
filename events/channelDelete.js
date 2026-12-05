const { AuditLogEvent } = require('discord.js');
const { logEvent } = require('../utils/auditLogger');

module.exports = {
  name: 'channelDelete',

  async execute(channel) {
    if (!channel.guild) return;
    try {
      const logs = await channel.guild.fetchAuditLogs({ type: AuditLogEvent.ChannelDelete, limit: 1 }).catch(() => null);
      const entry = logs?.entries?.first();
      const executor = entry?.executor;

      logEvent(channel.guild, 'channel_delete', {
        actorId: executor?.id,
        targetId: channel.id,
        description: `تم حذف القناة **#${channel.name}**`,
        fields: executor ? [{ name: 'بواسطة', value: `<@${executor.id}>`, inline: true }] : [],
      });
    } catch (err) {
      console.error('[AuditLog:channelDelete]', err.message);
    }
  },
};
