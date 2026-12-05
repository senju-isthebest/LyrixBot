const { AuditLogEvent } = require('discord.js');
const { logEvent } = require('../utils/auditLogger');

module.exports = {
  name: 'roleUpdate',

  async execute(oldRole, newRole) {
    try {
      const changes = [];
      if (oldRole.name !== newRole.name) changes.push({ name: 'الاسم', value: `${oldRole.name} → ${newRole.name}` });
      if (oldRole.hexColor !== newRole.hexColor) changes.push({ name: 'اللون', value: `${oldRole.hexColor} → ${newRole.hexColor}` });
      if (!oldRole.permissions.equals(newRole.permissions)) changes.push({ name: 'الصلاحيات', value: 'تغيّرت الصلاحيات' });
      if (changes.length === 0) return;

      const logs = await newRole.guild.fetchAuditLogs({ type: AuditLogEvent.RoleUpdate, limit: 1 }).catch(() => null);
      const entry = logs?.entries?.first();
      const executor = entry?.executor;

      logEvent(newRole.guild, 'role_update', {
        actorId: executor?.id,
        targetId: newRole.id,
        description: `تم تعديل الرتبة **${newRole.name}**`,
        fields: [...changes, ...(executor ? [{ name: 'بواسطة', value: `<@${executor.id}>`, inline: true }] : [])],
      });
    } catch (err) {
      console.error('[AuditLog:roleUpdate]', err.message);
    }
  },
};
