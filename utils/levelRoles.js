const { getEarnedLevelRoles } = require('./database');
const { fireTrigger } = require('./automationEngine');

async function checkLevelRoles(member, points) {
  const earned = getEarnedLevelRoles(member.guild.id, points);
  if (earned.length === 0) return [];

  const granted = [];
  for (const lr of earned) {
    if (member.roles.cache.has(lr.role_id)) continue;
    const role = member.guild.roles.cache.get(lr.role_id);
    if (!role) continue;
    try {
      await member.roles.add(role, `مكافأة مستوى — ${lr.points_required} نقطة`);
      granted.push(role);
      fireTrigger(member.guild, member, 'level_role_earned', { roleId: role.id });
    } catch (err) {
      console.error('[LevelRoles] فشل منح رتبة المكافأة:', err.message);
    }
  }
  return granted;
}

module.exports = { checkLevelRoles };
