const { AuditLogEvent } = require('discord.js');
const { handleSuspiciousAction, guardProtectedAccount } = require('../utils/antiNuke');
const { PROTECTED_ACCOUNT_IDS, OWNER_IDS } = require('../utils/config');
const { logEvent } = require('../utils/auditLogger');

module.exports = {
  name: 'guildBanAdd',

  async execute(ban, client) {
    try {
      const guild = ban.guild;
      const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.MemberBanAdd, limit: 1 }).catch(() => null);
      const entry = logs?.entries?.first();
      const executor = entry?.executor;

      logEvent(guild, 'ban_add', {
        actorId: executor?.id,
        targetId: ban.user.id,
        description: `تم حظر <@${ban.user.id}> (${ban.user.tag})`,
        fields: executor ? [{ name: 'بواسطة', value: `<@${executor.id}>`, inline: true }] : [],
      });

      if (!executor || executor.bot) return; // تجاهل الحظر اللي يسويه البوت نفسه (أوامر شرعية)

      if (PROTECTED_ACCOUNT_IDS.includes(ban.user.id) && !OWNER_IDS.includes(executor.id)) {
        await guild.bans.remove(ban.user.id, 'Anti-Nuke: إلغاء حظر حساب محمي تلقائياً').catch(() => {});
        await guardProtectedAccount(client, guild, executor.id, 'ban', ban.user.id);
        return;
      }

      await handleSuspiciousAction(client, guild, executor.id, 'ban', ban.user.id);
    } catch (err) {
      console.error('[AntiNuke:guildBanAdd]', err);
    }
  },
};
