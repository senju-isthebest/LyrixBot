const { EmbedBuilder } = require('discord.js');
const { OWNER_IDS }    = require('../config');

const COLOR_INFO     = 0x5865F2;
const COLOR_SUCCESS  = 0x57F287;
const COLOR_WARNING  = 0xFEE75C;
const COLOR_ERROR    = 0xED4245;
const COLOR_PROGRESS = 0xFF8C00;

/** @param {import('discord.js').Client} client */
async function _sendToOwners(client, embedData) {
  const embed = new EmbedBuilder()
    .setColor(embedData.color || COLOR_INFO)
    .setTitle(embedData.title)
    .setDescription(embedData.description)
    .setTimestamp();

  if (embedData.fields) embed.addFields(embedData.fields);

  for (const ownerId of OWNER_IDS) {
    try {
      const user = await client.users.fetch(ownerId);
      await user.send({ embeds: [embed] });
    } catch (_) {
    }
  }
}

/** Called once from ready.js after bot is fully online */
function logBotStarted(client, { guilds, users, radioCount }) {
  _sendToOwners(client, {
    color:       COLOR_SUCCESS,
    title:       '✅ البوت اشتغل بنجاح',
    description: [
      `🕐 <t:${Math.floor(Date.now() / 1000)}:F>`,
      `🖥️ **${guilds}** سيرفر | 👥 **${users.toLocaleString()}** عضو`,
      `📻 راديو: **${radioCount}** قناة نشطة`,
    ].join('\n'),
  });
}

/** Called at the start of the recovery scan */
function logRecoveryStarted(client, { channelIds, lastOnline }) {
  const ts = lastOnline
    ? `<t:${Math.floor(lastOnline / 1000)}:F>`
    : '`غير محدد — يبدأ من أول رسالة`';

  _sendToOwners(client, {
    color:       COLOR_INFO,
    title:       '🔄 بدأ الاسترداد',
    description: [
      `📡 القنوات المفحوصة: **${channelIds.length}**`,
      `⏱️ آخر تشغيل: ${ts}`,
    ].join('\n'),
  });
}

/** Called every CHECKPOINT_EVERY messages processed */
function logCheckpoint(client, { channelId, messageId, processed, pointsAwarded }) {
  _sendToOwners(client, {
    color:       COLOR_PROGRESS,
    title:       '💾 تم حفظ Checkpoint',
    description: [
      `📢 القناة: <#${channelId}>`,
      `🔖 آخر رسالة: \`${messageId}\``,
      `📊 رسائل مُعالَجة: **${processed}**`,
      `⭐ نقاط مُضافة: **${pointsAwarded}**`,
    ].join('\n'),
  });
}

/** Called once when recovery finishes (or is stopped) */
function logRecoveryComplete(client, { totalProcessed, totalPoints, durationMs, channels, stopped }) {
  const secs = (durationMs / 1000).toFixed(1);
  const rows = channels.map(c =>
    `• <#${c.channelId}>: **${c.processed}** رسالة → **${c.points}** نقطة`
  ).join('\n');

  if (stopped) {
    _sendToOwners(client, {
      color:       COLOR_ERROR,
      title:       '⛔ تم إيقاف الاسترداد',
      description: [
        `تم إيقاف الاسترداد التلقائي بأمر المالك.`,
        `📊 الرسائل المُعالَجة: **${totalProcessed}**`,
        `⭐ النقاط المُضافة: **${totalPoints}**`,
        `⏱️ المدة: **${secs}s**`,
        '',
        '**آخر التقدم:**',
        rows || '`لا توجد رسائل جديدة`',
        '',
        '🔒 تم تعطيل الاسترداد التلقائي عند الإقلاع القادم.',
      ].join('\n'),
    });
  } else {
    _sendToOwners(client, {
      color:       COLOR_SUCCESS,
      title:       '✅ اكتمل الاسترداد',
      description: [
        `📊 إجمالي الرسائل: **${totalProcessed}**`,
        `⭐ إجمالي النقاط: **${totalPoints}**`,
        `⏱️ المدة: **${secs}s**`,
        '',
        '**تفاصيل القنوات:**',
        rows || '`لا توجد رسائل جديدة`',
      ].join('\n'),
    });
  }
}

/** Called when a fatal error stops recovery */
function logRecoveryError(client, { channelId, error }) {
  _sendToOwners(client, {
    color:       COLOR_ERROR,
    title:       '❌ خطأ في الاسترداد',
    description: [
      `📢 القناة: <#${channelId}>`,
      `\`\`\`${String(error).slice(0, 800)}\`\`\``,
    ].join('\n'),
  });
}

function logLiveReady(client, { lastOnline }) {
  const ts = lastOnline
    ? `<t:${Math.floor(lastOnline / 1000)}:R>`
    : '`الآن`';

  _sendToOwners(client, {
    color:       COLOR_SUCCESS,
    title:       '🟢 النظام الحي جاهز',
    description: `سيتجاهل أي رسالة قبل ${ts}.`,
  });
}

function logJobDown(client, { jobName, error, consecutiveFailures }) {
  _sendToOwners(client, {
    color: COLOR_ERROR,
    title: `🔴 مهمة خلفية متوقفة: ${jobName}`,
    description: String(error).startsWith('STALLED:')
      ? `توقفت بصمت (لا فشل مسجَّل).\n\n\`\`\`${String(error).slice(0, 300)}\`\`\`\n\nراجع صفحة "صحة المهام" باللوحة.`
      : `فشلت **${consecutiveFailures}** مرات متتالية.\n\nآخر خطأ:\n\`\`\`${String(error).slice(0, 300)}\`\`\`\n\nراجع صفحة "صحة المهام" باللوحة للتفاصيل.`,
  });
}

function logJobRecovered(client, { jobName }) {
  _sendToOwners(client, {
    color: COLOR_SUCCESS,
    title: `🟢 مهمة خلفية رجعت تشتغل: ${jobName}`,
    description: 'المهمة نجحت بعد فترة توقف — لا حاجة لأي إجراء.',
  });
}

module.exports = {
  logBotStarted,
  logRecoveryStarted,
  logCheckpoint,
  logRecoveryComplete,
  logRecoveryError,
  logLiveReady,
  logJobDown,
  logJobRecovered,
};
