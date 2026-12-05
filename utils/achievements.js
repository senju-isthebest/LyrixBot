const { hasAchievement, awardAchievement, getUserAchievements, addNotification } = require('./database');
const { sendIfEnabled } = require('./dmSettings');
const { EmbedBuilder } = require('discord.js');
const { COLOR_GOLD } = require('./config');
const { applyGuildBranding } = require('./guildBranding');

const ACHIEVEMENTS = [
  { key: 'first_point',     name: 'أول خطوة',    description: 'حصلت على أول نقطة لك',        icon: '🌱', threshold: 1 },
  { key: 'century',         name: 'المئوية',       description: 'وصلت لـ 100 نقطة',            icon: '💯', threshold: 100 },
  { key: 'veteran',         name: 'المخضرم',       description: 'وصلت لـ 500 نقطة',            icon: '🎖️', threshold: 500 },
  { key: 'legend',          name: 'الأسطورة',      description: 'وصلت لـ 1000 نقطة',           icon: '👑', threshold: 1000 },
  { key: 'first_promotion', name: 'الترقية الأولى', description: 'حصلت على أول ترقية لك',       icon: '⬆️', event: true },
  { key: 'first_apply',     name: 'الخطوة الجريئة', description: 'قدّمت أول طلب تقديم لك',       icon: '📝', event: true },
];

const BY_KEY = Object.fromEntries(ACHIEVEMENTS.map(a => [a.key, a]));
// مرتّبة تصاعدياً حسب العتبة لفحص أسرع
const THRESHOLD_ACHIEVEMENTS = ACHIEVEMENTS.filter(a => a.threshold).sort((a, b) => a.threshold - b.threshold);

async function checkPointAchievements(user, guildId, newPoints) {
  const newlyEarned = [];

  for (const ach of THRESHOLD_ACHIEVEMENTS) {
    if (newPoints < ach.threshold) break; // مرتّبة تصاعدياً، لا داعي لفحص الباقي
    if (hasAchievement(user.id, guildId, ach.key)) continue;
    if (awardAchievement(user.id, guildId, ach.key)) newlyEarned.push(ach);
  }

  for (const ach of newlyEarned) {
    await announceAchievement(user, guildId, ach);
  }

  return newlyEarned;
}

async function grantEventAchievement(user, guildId, key) {
  const ach = BY_KEY[key];
  if (!ach) return false;
  if (!awardAchievement(user.id, guildId, key)) return false; // كان عنده مسبقاً
  await announceAchievement(user, guildId, ach);
  return true;
}

async function announceAchievement(user, guildId, ach) {
  addNotification(guildId, user.id, `${ach.icon} إنجاز جديد: ${ach.name}`, ach.description, 'success');

  const embed = new EmbedBuilder()
    .setColor(COLOR_GOLD)
    .setTitle(`${ach.icon} إنجاز جديد!`)
    .setDescription(`**${ach.name}**\n${ach.description}`)
    .setFooter({ text: 'Lyrix Achievements' })
    .setTimestamp();

  applyGuildBranding(embed, guildId, { fallbackColor: COLOR_GOLD, footer: 'Lyrix Achievements' });

  await sendIfEnabled(user, guildId, { embeds: [embed] });
}

function getAllDefinitions() {
  return ACHIEVEMENTS;
}

function getUserAchievementsWithDetails(userId, guildId) {
  const earned = getUserAchievements(userId, guildId);
  const earnedMap = new Map(earned.map(e => [e.achievement_key, e.earned_at]));
  return ACHIEVEMENTS.map(ach => ({
    ...ach,
    earned: earnedMap.has(ach.key),
    earnedAt: earnedMap.get(ach.key) || null,
  }));
}

module.exports = {
  ACHIEVEMENTS, checkPointAchievements, grantEventAchievement,
  getAllDefinitions, getUserAchievementsWithDetails,
};
