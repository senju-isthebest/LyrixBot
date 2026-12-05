const db = require('../../utils/database');
const applyTypes = require('../../utils/applyTypes');
const { getReviewChannelId } = applyTypes;
const { APPLY_COOLDOWN_DAYS } = require('../../utils/config');
const { getConfig } = require('../../utils/configResolver');
const env = require('../config/env');
const discordApi = require('./discordApi');
const { isChannelInGuild } = require('./guildChannelGuard');
const { logError } = require('./errorTracking');

const { grantEventAchievement } = require('../../utils/achievements');

function getEffectiveQuestions(typeKey, guildId) {
  return applyTypes.getTypeQuestions(guildId, typeKey);
}

function checkSubmissionBlockers(userId, guildId, typeKey) {
  const settings = db.getApplySettings(guildId);
  if (!settings.is_open) return 'apply.closedDesc';

  if (db.isBlacklisted(userId, guildId)) return 'blacklisted';

  const lastRejected = db.getLastRejectedApplication(userId, guildId, typeKey);
  const row = db.getGuildApplyTypeRow(guildId, typeKey);
  const applyCooldownDays = row && row.cooldown_days != null
    ? row.cooldown_days
    : (getConfig(guildId, 'APPLY_COOLDOWN_DAYS') ?? APPLY_COOLDOWN_DAYS);
  if (lastRejected && applyCooldownDays > 0) {
    const reviewedAtMs = new Date(lastRejected.reviewed_at.replace(' ', 'T')).getTime();
    const unlockAtMs = reviewedAtMs + applyCooldownDays * 24 * 60 * 60 * 1000;
    if (!isNaN(unlockAtMs) && Date.now() < unlockAtMs) return 'cooldown';
  }

  const pending = db.getPendingApplication(userId, guildId);
  if (pending) return 'pending';

  return null;
}

async function submitWebApplication(guildId, user, typeKey, answers) {
  const type = applyTypes.getApplicableTypes(guildId)[typeKey];
  if (!type) throw new Error('Unknown application type');

  const applicationId = db.createApplication(user.id, guildId, typeKey, answers);

  const sendableUser = { id: user.id, send: (payload) => discordApi.sendDM(user.id, payload) };
  await grantEventAchievement(sendableUser, guildId, 'first_apply').catch(() => {});
  const questions = getEffectiveQuestions(typeKey, guildId);

  const embed = {
    author: { name: user.username, icon_url: user.avatar },
    title: `📝 طلب تقديم (عبر الويب) — ${type.label}`,
    thumbnail: { url: user.avatar },
    color: 0x2f3136,
    fields: [
      ...questions.map(q => ({ name: q.label, value: `\`${answers[q.id] ?? '—'}\``, inline: true })),
      { name: '\u200B', value: '\u200B' },
      { name: 'العضو', value: `<@${user.id}> — \`${user.id}\``, inline: false },
      { name: 'رقم الطلب', value: `\`#${applicationId}\``, inline: false },
      { name: 'المصدر', value: '🌐 لوحة التحكم', inline: false },
    ],
    timestamp: new Date().toISOString(),
  };

  const components = [{
    type: 1,
    components: [
      { type: 2, style: 3, custom_id: `apply_accept_${applicationId}`, label: '✅ قبول' },
      { type: 2, style: 4, custom_id: `apply_reject_${applicationId}`, label: '❌ رفض' },
    ],
  }];

  try {
    const reviewChannelId = getReviewChannelId(guildId, typeKey);
    if (reviewChannelId && await isChannelInGuild(discordApi, guildId, reviewChannelId)) {
      const msg = await discordApi.sendChannelMessage(reviewChannelId, { embeds: [embed], components });
      db.setApplicationLogMessage(applicationId, reviewChannelId, msg.id);
    } else {
      console.warn(`[Web Apply] قناة المراجعة الثابتة لقسم ${typeKey} لا تنتمي للسيرفر ${guildId} — لم تُرسل رسالة المراجعة (الطلب #${applicationId} محفوظ ويظهر بلوحة التحكم).`);
    }
  } catch (err) {
    logError('WebApplyReviewMessage', err, { guildId, applicationId });
  }

  return applicationId;
}

module.exports = { getEffectiveQuestions, checkSubmissionBlockers, submitWebApplication };
