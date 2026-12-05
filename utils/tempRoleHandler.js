const { getDueTempRoles, markTempRoleExpired } = require('./database');

async function checkDueTempRoles(client) {
  const due = getDueTempRoles();
  for (const tr of due) {
    try {
      const guild = await client.guilds.fetch(tr.guild_id).catch(() => null);
      if (!guild) { markTempRoleExpired(tr.id); continue; }

      const member = await guild.members.fetch(tr.user_id).catch(() => null);
      const role = guild.roles.cache.get(tr.role_id);

      if (member && role && member.roles.cache.has(role.id)) {
        await member.roles.remove(role, 'Temporary role expired').catch(err => console.error('[TempRoles]', err.message));
      }

      markTempRoleExpired(tr.id);
    } catch (err) {
      console.error('[TempRoles] فشل معالجة رتبة مؤقتة منتهية:', err);
    }
  }
}

module.exports = { checkDueTempRoles };
