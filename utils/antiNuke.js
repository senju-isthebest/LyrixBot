const {
  ANTINUKE_ENABLED,
  ANTINUKE_WINDOW_MS,
  ANTINUKE_BAN_THRESHOLD,
  ANTINUKE_KICK_THRESHOLD,
  ANTINUKE_ROLE_DELETE_THRESHOLD: DEFAULT_ANTINUKE_ROLE_DELETE_THRESHOLD,
  ANTINUKE_QUARANTINE_ROLE_ID: DEFAULT_ANTINUKE_QUARANTINE_ROLE_ID,
  PROTECTED_ACCOUNT_IDS,
  OWNER_IDS,
} = require('./config');
const { getConfig } = require('./configResolver');
const { logAntiNukeIncident } = require('./database');

const counters = new Map();

const THRESHOLDS = {
  ban: ANTINUKE_BAN_THRESHOLD,
  kick: ANTINUKE_KICK_THRESHOLD,
  roleDelete: DEFAULT_ANTINUKE_ROLE_DELETE_THRESHOLD,
};

function isExempt(userId) {
  return OWNER_IDS.includes(userId) || PROTECTED_ACCOUNT_IDS.includes(userId);
}

function recordAction(guildId, executorId, actionType) {
  const key = `${guildId}:${executorId}:${actionType}`;
  const now = Date.now();
  const entry = counters.get(key);

  if (!entry || now - entry.firstTs > ANTINUKE_WINDOW_MS) {
    counters.set(key, { count: 1, firstTs: now });
    return false;
  }

  entry.count++;
  const threshold = actionType === 'roleDelete'
    ? (getConfig(guildId, 'ANTINUKE_ROLE_DELETE_THRESHOLD') ?? THRESHOLDS.roleDelete)
    : (THRESHOLDS[actionType] ?? 999);
  if (entry.count >= threshold) {
    counters.delete(key); // ريست بعد التدخل لمنع تكرار الإجراء لكل حدث جديد
    return true;
  }
  return false;
}

async function alertOwner(client, guild, title, details) {
  for (const ownerId of OWNER_IDS) {
    try {
      const owner = await client.users.fetch(ownerId).catch(() => null);
      if (!owner) continue;
      await owner.send({
        content: [
          `🚨 **${title}**`,
          `🖥️ السيرفر: **${guild.name}**`,
          ...details,
        ].join('\n'),
      }).catch(() => {});
    } catch { /* تجاهل */ }
  }
}

async function mitigateExecutor(guild, executorId, reason) {
  try {
    const member = await guild.members.fetch(executorId).catch(() => null);
    if (!member || !member.moderatable) return 'تعذّر التخفيف (رتبة المنفذ أعلى من البوت أو غير موجود)';

    const quarantineRoleId = getConfig(guild.id, 'ANTINUKE_QUARANTINE_ROLE_ID');
    if (quarantineRoleId) {
      const quarantineRole = guild.roles.cache.get(quarantineRoleId);
      if (quarantineRole) {
        const currentRoles = member.roles.cache.filter(r => r.id !== guild.id);
        await member.roles.remove(currentRoles, reason).catch(() => {});
        await member.roles.add(quarantineRole, reason).catch(() => {});
        return `تم حجر الحساب وسحب جميع رتبه (${currentRoles.size} رتبة)`;
      }
    }

    await member.timeout(60 * 60 * 1000, reason).catch(() => {});
    return 'تم تفعيل تايم آوت طارئ لمدة ساعة';
  } catch (err) {
    return `فشل التخفيف: ${err.message}`;
  }
}

async function handleSuspiciousAction(client, guild, executorId, actionType, targetId) {
  if (!ANTINUKE_ENABLED) return;
  if (isExempt(executorId)) return; // الأونر والحسابات المحمية معفيّة من الفحص

  const exceeded = recordAction(guild.id, executorId, actionType);
  if (!exceeded) return;

  const response = await mitigateExecutor(guild, executorId, `Anti-Nuke: تجاوز حد ${actionType}`);
  logAntiNukeIncident(guild.id, executorId, actionType, targetId, response);

  await alertOwner(client, guild, `Anti-Nuke: نشاط مشبوه (${actionType})`, [
    `👤 المنفذ: <@${executorId}> (\`${executorId}\`)`,
    targetId ? `🎯 آخر هدف: <@${targetId}> (\`${targetId}\`)` : null,
    `🛡️ الإجراء المتخذ: ${response}`,
  ].filter(Boolean));
}

async function guardProtectedAccount(client, guild, executorId, actionType, targetId) {
  if (!ANTINUKE_ENABLED) return;
  if (!PROTECTED_ACCOUNT_IDS.includes(targetId)) return;
  if (isExempt(executorId)) return;

  logAntiNukeIncident(guild.id, executorId, `protected_${actionType}`, targetId, 'تنبيه فوري');
  await alertOwner(client, guild, `🛡️ محاولة استهداف حساب محمي! (${actionType})`, [
    `👤 المنفذ: <@${executorId}> (\`${executorId}\`)`,
    `🎯 الحساب المحمي: <@${targetId}> (\`${targetId}\`)`,
  ]);
}

module.exports = { recordAction, handleSuspiciousAction, guardProtectedAccount, isExempt, mitigateExecutor };
