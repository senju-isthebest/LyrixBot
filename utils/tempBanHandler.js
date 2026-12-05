const { getDueTempBans, finishTempBan, recordTempBanFailure } = require('./database');
const { unbanUser, tempBanMarker, sendModLog } = require('./moderation');
const { EmbedBuilder } = require('discord.js');
const { COLOR_ORANGE } = require('./config');

const MAX_ATTEMPTS = 10;

async function checkDueTempBans(client) {
  for (const row of getDueTempBans()) {
    try {
      const guild = await client.guilds.fetch(row.guild_id).catch(() => null);
      if (!guild) { finishTempBan(row.id, 'failed'); continue; } // البوت خرج من السيرفر: لا شيء يُمكن فعله

      // هل لا يزال محظوراً، وبحظرنا نحن؟
      let ban = null;
      try {
        ban = await guild.bans.fetch({ user: row.user_id, force: true });
      } catch (err) {
        if (err?.code === 10026) { finishTempBan(row.id, 'expired'); continue; } // Unknown Ban: رُفع بطريقة أخرى
        throw err;
      }
      if (!ban || !String(ban.reason || '').includes(tempBanMarker(row.expires_at))) {
        finishTempBan(row.id, 'superseded');
        continue;
      }

      const result = await unbanUser(guild, row.user_id, client.user, 'انتهت مدة الحظر المؤقت');
      finishTempBan(row.id, 'expired');
      void result;
    } catch (err) {
      console.error('[TempBan] فشل رفع حظر مؤقت:', err.message);
      const state = recordTempBanFailure(row.id, MAX_ATTEMPTS);
      if (state?.status === 'failed') await notifyGaveUp(client, row, err.message).catch(() => {});
    }
  }
}

async function notifyGaveUp(client, row, errorMessage) {
  const guild = await client.guilds.fetch(row.guild_id).catch(() => null);
  if (!guild) return;
  const embed = new EmbedBuilder()
    .setColor(COLOR_ORANGE)
    .setTitle('⚠️ تعذّر رفع الحظر المؤقت تلقائياً')
    .addFields(
      { name: 'الحساب', value: `<@${row.user_id}> (${row.user_id})`, inline: true },
      { name: 'المحاولات', value: String(MAX_ATTEMPTS), inline: true },
      { name: 'الخطأ', value: String(errorMessage).slice(0, 900) },
      { name: 'المطلوب', value: 'ارفع الحظر يدوياً (`/unban`) وتأكد من صلاحية «حظر الأعضاء» للبوت.' },
    );
  await sendModLog(guild, embed);
}

module.exports = { checkDueTempBans };
