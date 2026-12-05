const { AuditLogEvent } = require('discord.js');
const { handleSuspiciousAction, guardProtectedAccount } = require('../utils/antiNuke');
const { voiceUsers } = require('../utils/voiceTracker');
const { resolveWelcomeLeaveSettings, sendLeaveMessage } = require('../utils/welcomeMessages');
const { logEvent } = require('../utils/auditLogger');
const { fireTrigger } = require('../utils/automationEngine');

module.exports = {
  name: 'guildMemberRemove',

  async execute(member, client) {
    // تنظيف تتبع الفويس بغض النظر عن السبب
    voiceUsers.delete(member.id);

    logEvent(member.guild, 'member_leave', {
      targetId: member.id,
      description: `${member.user.tag} (<@${member.id}>) غادر السيرفر`,
      fields: [{ name: 'عدد الأعضاء الآن', value: `${member.guild.memberCount}`, inline: true }],
    });

    fireTrigger(member.guild, member, 'member_leave').catch(() => {});

    if (!member.user.bot) {
      const settings = resolveWelcomeLeaveSettings(member.guild.id);
      if (settings.leaveEnabled && settings.leaveChannelId) {
        sendLeaveMessage(member.guild, member.user, member.guild.memberCount, settings.leaveChannelId, settings.leaveMessage)
          .catch(err => console.error('[Leave]', err));
      }
    }

    try {
      const guild = member.guild;

      await new Promise(r => setTimeout(r, 1200));

      const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.MemberKick, limit: 3 }).catch(() => null);
      const entry = logs?.entries?.find(e =>
        e.target?.id === member.id && (Date.now() - e.createdTimestamp) < 5000
      );
      if (!entry) return;

      const executor = entry.executor;
      if (!executor || executor.bot) return;

      await guardProtectedAccount(client, guild, executor.id, 'kick', member.id);
      await handleSuspiciousAction(client, guild, executor.id, 'kick', member.id);
    } catch (err) {
      console.error('[AntiNuke:guildMemberRemove]', err);
    }
  },
};
