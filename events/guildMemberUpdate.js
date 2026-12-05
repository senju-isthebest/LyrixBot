const { AuditLogEvent } = require('discord.js');
const { PROTECTED_ACCOUNT_IDS, OWNER_IDS } = require('../utils/config');
const { guardProtectedAccount } = require('../utils/antiNuke');
const { fireTrigger, consumeSelfCaused } = require('../utils/automationEngine');

async function fireRoleChangeAutomations(oldMember, newMember) {
  if (!oldMember || oldMember.partial || !newMember?.guild || newMember.user?.bot) return;
  const before = oldMember.roles.cache, after = newMember.roles.cache;
  const added = [...after.keys()].filter(id => !before.has(id) && id !== newMember.guild.id);
  const removed = [...before.keys()].filter(id => !after.has(id) && id !== newMember.guild.id);
  for (const roleId of added) {
    const depth = consumeSelfCaused(newMember.guild.id, newMember.id, roleId, 'added');
    await fireTrigger(newMember.guild, newMember, 'role_added', { roleId, depth });
  }
  for (const roleId of removed) {
    const depth = consumeSelfCaused(newMember.guild.id, newMember.id, roleId, 'removed');
    await fireTrigger(newMember.guild, newMember, 'role_removed', { roleId, depth });
  }
}

const OWNER_ID = OWNER_IDS[0];

module.exports = {
  name: 'guildMemberUpdate',

  async execute(oldMember, newMember, client) {
    try { await fireRoleChangeAutomations(oldMember, newMember); } catch (err) { console.error('[Automation:roles]', err.message); }

    if (!PROTECTED_ACCOUNT_IDS.includes(newMember.id)) return;

    try {
      if (newMember.communicationDisabledUntilTimestamp) {
        await new Promise(r => setTimeout(r, 1000));

        const logs = await newMember.guild.fetchAuditLogs({ type: AuditLogEvent.MemberUpdate, limit: 3 });
        const log = logs.entries.find(e => e.target?.id === newMember.id && (Date.now() - e.createdTimestamp) < 5000);
        const executor = log?.executor;

        if (!executor || !OWNER_IDS.includes(executor.id)) {
          await newMember.timeout(null, 'Auto protection');
          if (OWNER_ID) {
            const owner = await client.users.fetch(OWNER_ID).catch(() => null);
            await owner?.send({
              content: `🚨 تنبيه أمني\n\n⚠️ في شخص حاول يعطي تايم أوت!\n\n👤 الحساب: ${newMember.user.tag} (${newMember.id})\n⚒️ المنفذ: ${executor ? `${executor.tag} (${executor.id})` : 'غير معروف'}\n\n🛡️ تم إلغاء التايم أوت تلقائيًا`,
            }).catch(() => {});
          }
          if (executor) await guardProtectedAccount(client, newMember.guild, executor.id, 'timeout', newMember.id);
        }
      }

      const removedRoles = oldMember.roles.cache.filter(r => !newMember.roles.cache.has(r.id));
      if (removedRoles.size > 0) {
        await new Promise(r => setTimeout(r, 800));
        const logs = await newMember.guild.fetchAuditLogs({ type: AuditLogEvent.MemberRoleUpdate, limit: 3 });
        const log = logs.entries.find(e => e.target?.id === newMember.id && (Date.now() - e.createdTimestamp) < 5000);
        const executor = log?.executor;

        if (executor && !OWNER_IDS.includes(executor.id)) {
          await newMember.roles.add(removedRoles, 'Auto protection — استرجاع رتب محمية').catch(() => {});
          if (OWNER_ID) {
            const owner = await client.users.fetch(OWNER_ID).catch(() => null);
            await owner?.send({
              content: `🚨 تنبيه أمني\n\n⚠️ في شخص حاول يسحب رتب من حساب محمي!\n\n👤 الحساب: ${newMember.user.tag} (${newMember.id})\n⚒️ المنفذ: ${executor.tag} (${executor.id})\n🎖️ الرتب المسحوبة: ${removedRoles.map(r => r.name).join(', ')}\n\n🛡️ تم استرجاع الرتب تلقائيًا`,
            }).catch(() => {});
          }
          await guardProtectedAccount(client, newMember.guild, executor.id, 'role_strip', newMember.id);
        }
      }

    } catch (err) {
      console.error(err);
    }
  },
};
