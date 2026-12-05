const db = require('./database');

function getMemberCurrentTier(member) {
  const tiers = db.getPromotionTiers(member.guild.id);
  let highestIndex = -1;
  let highestTier  = null;

  for (let i = 0; i < tiers.length; i++) {
    if (member.roles.cache.has(tiers[i].role_id)) {
      if (i > highestIndex) {
        highestIndex = i;
        highestTier  = tiers[i];
      }
    }
  }

  return { tier: highestTier, tierIndex: highestIndex };
}

async function checkPromotion(client, userId, guildId, currentPoints) {
  try {
    const guild  = client.guilds.cache.get(guildId);
    if (!guild) return null;

    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member || member.user.bot) return null;

    const { tier: currentTier, tierIndex } = getMemberCurrentTier(member);
    if (!currentTier) return null;

    const tiers = db.getPromotionTiers(guildId);
    const nextTier = tiers[tierIndex + 1];
    if (!nextTier) return null;

    if (currentPoints < currentTier.points_required) return null;

    return { member, currentTier, nextTier, tierIndex };
  } catch (err) {
    console.error('[PromotionChecker] خطأ:', err);
    return null;
  }
}

function validateTierOrder(client) {
  const guildIds = client ? [...client.guilds.cache.keys()] : [];
  for (const guildId of guildIds) {
    const tiers = db.getPromotionTiers(guildId);
    const warnings = [];
    for (let i = 1; i < tiers.length; i++) {
      const prev = tiers[i - 1];
      const cur  = tiers[i];
      if (prev.points_required != null && cur.points_required != null && cur.points_required < prev.points_required) {
        warnings.push(`"${prev.name}" (${prev.points_required} نقطة) تسبق "${cur.name}" (${cur.points_required} نقطة) في القائمة رغم أن نقاطها أقل`);
      }
    }
    if (warnings.length > 0) {
      console.warn(`⚠️  [PromotionChecker] تحذير (سيرفر ${guildId}): ترتيب رتب الترقية قد يكون غير مقصود:`);
      warnings.forEach(w => console.warn(`   • ${w}`));
      console.warn('   ملاحظة: الهرمية تُحدَّد بترتيب القائمة نفسها وليس points_required — راجع إعدادات الترقية بلوحة التحكم لو هذا غير مقصود.');
    }
  }
}

function getTierFromRoleIds(roleIds = [], guildId) {
  const tiers = db.getPromotionTiers(guildId);
  let highestIndex = -1;
  let highestTier  = null;

  for (let i = 0; i < tiers.length; i++) {
    if (roleIds.includes(tiers[i].role_id)) {
      if (i > highestIndex) {
        highestIndex = i;
        highestTier  = tiers[i];
      }
    }
  }

  return { tier: highestTier, tierIndex: highestIndex, nextTier: tiers[highestIndex + 1] || null };
}

module.exports = { checkPromotion, getMemberCurrentTier, validateTierOrder, getTierFromRoleIds };
