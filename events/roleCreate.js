const { AuditLogEvent } = require('discord.js');
const { logEvent } = require('../utils/auditLogger');

module.exports = {
  name: 'roleCreate',

  async execute(role) {
    try {
      const logs = await role.guild.fetchAuditLogs({ type: AuditLogEvent.RoleCreate, limit: 1 }).catch(() => null);
      const entry = logs?.entries?.first();
      const executor = entry?.executor;

      logEvent(role.guild, 'role_create', {
        actorId: executor?.id,
        targetId: role.id,
        description: `تم إنشاء الرتبة **${role.name}**`,
        fields: executor ? [{ name: 'بواسطة', value: `<@${executor.id}>`, inline: true }] : [],
      });
    } catch (err) {
      console.error('[AuditLog:roleCreate]', err.message);
    }
  },
};
