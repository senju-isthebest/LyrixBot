const { recordVoiceMinute, getUser } = require('./database');
const { EmbedBuilder }               = require('discord.js');
const { checkPromotion }             = require('./promotionChecker');
const { formatGainedPoints }         = require('./bonusManager');
const { sendIfEnabled }              = require('./dmSettings');
const { checkPointAchievements }     = require('./achievements');
const { checkLevelRoles }            = require('./levelRoles');
const { getConfig }                  = require('./configResolver');
const { applyGuildBranding }         = require('./guildBranding');
const {
  VOICE_MINUTES_PER_POINT,
  VOICE_CHECK_INTERVAL_MS,
  ALLOWED_ROLE_IDS,
  POINTS_LOG_CHANNEL_ID,
  COLOR_SUCCESS,
  COLOR_GOLD,
} = require('./config');

const voiceUsers = new Map();

function startVoiceTracker(client) {
  setInterval(async () => {
    for (const [userId, { guildId }] of voiceUsers) {
      try {
        const guild  = client.guilds.cache.get(guildId);
        if (!guild) continue;
        const member = guild.members.cache.get(userId);
        if (!member) continue;

        for (const q of require('./questEngine').recordVoiceMinutes(guildId, userId, Math.max(1, Math.round(VOICE_CHECK_INTERVAL_MS / 60000)))) {
          member.send({ content: `🏆 أكملت المهمة اليومية **${q.title}**${q.reward_points ? ` وحصلت على **${q.reward_points}** نقطة!` : '!'}` }).catch(() => {});
        }

        const allowedRoleIds = getConfig(guildId, 'ALLOWED_ROLE_IDS') || ALLOWED_ROLE_IDS || [];
        if (allowedRoleIds.length > 0) {
          const hasRole = member.roles.cache.some(r => allowedRoleIds.includes(r.id));
          if (!hasRole) continue;
        }

        const earned = recordVoiceMinute(userId, guildId, VOICE_MINUTES_PER_POINT);

        if (earned) {
          // Fetch updated user data
          const userData = getUser(userId, guildId);

          const pointsLogChannelId = getConfig(guildId, 'POINTS_LOG_CHANNEL_ID') || POINTS_LOG_CHANNEL_ID;
          if (pointsLogChannelId && pointsLogChannelId !== '000000000000000000') {
            const logChannel = guild.channels.cache.get(pointsLogChannelId);
            if (logChannel) {
              const embed = new EmbedBuilder()
                .setDescription(`⭐ <@${userId}> كسب ${formatGainedPoints(1, guildId)} نقطة عن طريق **الفويس**!\n💰 الرصيد الحالي: **${userData.points}** نقطة`)
                .setTimestamp();
              applyGuildBranding(embed, guildId, { fallbackColor: COLOR_SUCCESS });
              logChannel.send({ embeds: [embed] }).catch(() => {});
            }
          }

          // فحص أهلية الترقية
          const eligible = await checkPromotion(client, userId, guildId, userData.points);
          const user = await client.users.fetch(userId).catch(() => null);

          if (eligible && user) {
            const { currentTier, nextTier } = eligible;
            const dmEmbed = new EmbedBuilder()
              .setTitle('🎉 أنت مؤهل للترقية!')
              .setDescription(
                `وصلت للنقاط المطلوبة للترقية من **${currentTier.name}** إلى **${nextTier.name}**!\n\n` +
                `استخدم الأمر \`/request-promotion\` في السيرفر لتقديم طلب ترقيتك.`
              )
              .addFields(
                { name: '⭐ نقاطك', value: `**${userData.points}**`, inline: true },
                { name: '🎯 المطلوب', value: `**${currentTier.points_required}**`, inline: true },
              )
              .setTimestamp();
            applyGuildBranding(dmEmbed, guildId, { fallbackColor: COLOR_GOLD });

            await sendIfEnabled(user, guildId, { embeds: [dmEmbed] }); // يحترم /settings dm
          }

          if (user) await checkPointAchievements(user, guildId, userData.points).catch(() => {});

          await checkLevelRoles(member, userData.points).catch(() => {});
        }
      } catch (err) {
        console.error(`[VoiceTracker] خطأ مع ${userId}:`, err);
      }
    }
  }, VOICE_CHECK_INTERVAL_MS);

  console.log('🎙️ Voice tracker شغّال');
}

module.exports = { voiceUsers, startVoiceTracker };
