const { saveServerBackup, getServerBackup } = require('./database');

/** يأخذ لقطة كاملة من رتب وقنوات السيرفر الحالية */
async function createSnapshot(guild, label, createdBy) {
  const roles = guild.roles.cache
    .filter(r => r.id !== guild.id) // استبعاد @everyone
    .map(r => ({
      id: r.id,
      name: r.name,
      color: r.color,
      hoist: r.hoist,
      mentionable: r.mentionable,
      permissions: r.permissions.bitfield.toString(),
      position: r.position,
    }));

  const channels = guild.channels.cache.map(c => ({
    id: c.id,
    name: c.name,
    type: c.type,
    parentId: c.parentId,
    position: c.position,
    topic: c.topic || null,
    nsfw: c.nsfw || false,
    overwrites: c.permissionOverwrites?.cache.map(o => ({
      id: o.id, type: o.type, allow: o.allow.bitfield.toString(), deny: o.deny.bitfield.toString(),
    })) || [],
  }));

  const snapshot = { roles, channels, takenAt: new Date().toISOString() };
  return saveServerBackup(guild.id, label, snapshot, createdBy);
}

async function restoreSnapshot(guild, backupId, { restoreRoles = true, restoreChannels = false } = {}) {
  const backup = getServerBackup(backupId);
  if (!backup || backup.guild_id !== guild.id) throw new Error('نسخة احتياطية غير موجودة أو لسيرفر مختلف.');

  const report = { rolesRestored: 0, channelsRestored: 0, errors: [] };

  if (restoreRoles) {
    const sortedRoles = [...backup.snapshot.roles].sort((a, b) => a.position - b.position);
    for (const roleData of sortedRoles) {
      const exists = guild.roles.cache.has(roleData.id);
      if (exists) continue;

      try {
        await guild.roles.create({
          name: roleData.name,
          color: roleData.color,
          hoist: roleData.hoist,
          mentionable: roleData.mentionable,
          permissions: BigInt(roleData.permissions),
          reason: `استرجاع من نسخة احتياطية #${backupId}`,
        });
        report.rolesRestored++;
      } catch (err) {
        report.errors.push(`رتبة "${roleData.name}": ${err.message}`);
      }
    }
  }

  if (restoreChannels) {
    const sortedChannels = [...backup.snapshot.channels].sort((a, b) => a.position - b.position);
    for (const chData of sortedChannels) {
      const exists = guild.channels.cache.has(chData.id);
      if (exists) continue;

      try {
        await guild.channels.create({
          name: chData.name,
          type: chData.type,
          topic: chData.topic || undefined,
          nsfw: chData.nsfw,
          reason: `استرجاع من نسخة احتياطية #${backupId}`,
        });
        report.channelsRestored++;
      } catch (err) {
        report.errors.push(`قناة "${chData.name}": ${err.message}`);
      }
    }
  }

  return report;
}

module.exports = { createSnapshot, restoreSnapshot };
