const { AuditLogEvent } = require('discord.js');
const { logEvent } = require('../utils/auditLogger');

module.exports = {
  name: 'channelUpdate',

  async execute(oldChannel, newChannel) {
    if (!newChannel.guild) return;
    try {
      const changes = [];
      if (oldChannel.name !== newChannel.name) changes.push({ name: 'الاسم', value: `${oldChannel.name} → ${newChannel.name}` });
      if (oldChannel.topic !== newChannel.topic && (oldChannel.topic || newChannel.topic)) {
        changes.push({ name: 'الوصف', value: `${(oldChannel.topic || '—').slice(0, 200)} → ${(newChannel.topic || '—').slice(0, 200)}` });
      }
      if (oldChannel.nsfw !== newChannel.nsfw) changes.push({ name: 'NSFW', value: `${oldChannel.nsfw} → ${newChannel.nsfw}` });
      if (changes.length === 0) return;

      const logs = await newChannel.guild.fetchAuditLogs({ type: AuditLogEvent.ChannelUpdate, limit: 1 }).catch(() => null);
      const entry = logs?.entries?.first();
      const executor = entry?.executor;

      logEvent(newChannel.guild, 'channel_update', {
        actorId: executor?.id,
        targetId: newChannel.id,
        description: `تم تعديل القناة <#${newChannel.id}>`,
        fields: [...changes, ...(executor ? [{ name: 'بواسطة', value: `<@${executor.id}>`, inline: true }] : [])],
      });
    } catch (err) {
      console.error('[AuditLog:channelUpdate]', err.message);
    }
  },
};
