const { AuditLogEvent } = require('discord.js');
const { logEvent } = require('../utils/auditLogger');

module.exports = {
  name: 'roleDelete',

  async execute(role) {
    try {
      const logs = await role.guild.fetchAuditLogs({ type: AuditLogEvent.RoleDelete, limit: 1 }).catch(() => null);
      const entry = logs?.entries?.first();
      const executor = entry?.executor;

      logEvent(role.guild, 'role_delete', {
        actorId: executor?.id,
        targetId: role.id,
        description: `تم حذف الرتبة **${role.name}**`,
        fields: executor ? [{ name: 'بواسطة', value: `<@${executor.id}>`, inline: true }] : [],
      });
    } catch (err) {
      console.error('[AuditLog:roleDelete]', err.message);
    }
  },
};
