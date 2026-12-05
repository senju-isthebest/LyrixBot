const { AuditLogEvent } = require('discord.js');
const { logEvent } = require('../utils/auditLogger');

module.exports = {
  name: 'guildBanRemove',

  async execute(ban) {
    try {
      const logs = await ban.guild.fetchAuditLogs({ type: AuditLogEvent.MemberBanRemove, limit: 1 }).catch(() => null);
      const entry = logs?.entries?.first();
      const executor = entry?.executor;

      logEvent(ban.guild, 'ban_remove', {
        actorId: executor?.id,
        targetId: ban.user.id,
        description: `تم فك حظر <@${ban.user.id}> (${ban.user.tag})`,
        fields: executor ? [{ name: 'بواسطة', value: `<@${executor.id}>`, inline: true }] : [],
      });
    } catch (err) {
      console.error('[AuditLog:guildBanRemove]', err.message);
    }
  },
};
