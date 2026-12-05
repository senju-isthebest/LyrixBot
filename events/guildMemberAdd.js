const { resolveWelcomeLeaveSettings, sendWelcomeMessage } = require('../utils/welcomeMessages');
const { resolveUsedInvite } = require('../utils/inviteTracker');
const { logEvent } = require('../utils/auditLogger');
const { checkRaid } = require('../utils/antiRaid');
const { fireTrigger } = require('../utils/automationEngine');

module.exports = {
  name: 'guildMemberAdd',

  async execute(member, client) {
    await checkRaid(member).catch(err => console.error('[AntiRaid]', err.message));

    resolveUsedInvite(client, member).catch(err => console.error('[InviteTracker:guildMemberAdd]', err.message));

    logEvent(member.guild, 'member_join', {
      targetId: member.id,
      description: `${member.user.tag} (<@${member.id}>) انضم للسيرفر`,
      fields: [
        { name: 'حساب أُنشئ', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`, inline: true },
        { name: 'عدد الأعضاء الآن', value: `${member.guild.memberCount}`, inline: true },
      ],
    });

    fireTrigger(member.guild, member, 'member_join').catch(() => {});

    if (member.user.bot) return; // ما نرحب بالبوتات الثانية

    const settings = resolveWelcomeLeaveSettings(member.guild.id);
    if (!settings.welcomeEnabled || !settings.welcomeChannelId) return;

    await sendWelcomeMessage(member, settings.welcomeChannelId, settings.welcomeMessage, settings.welcomeDmEnabled);
  },
};
