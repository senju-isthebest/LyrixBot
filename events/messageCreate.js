const { recordMessage, getUser, isFeatureEnabled } = require('../utils/database');
const { EmbedBuilder }           = require('discord.js');
const { checkPromotion }         = require('../utils/promotionChecker');
const { handleLiveMessage }      = require('../utils/tracking/liveHandler');
const { formatGainedPoints }     = require('../utils/bonusManager');
const { checkMentionScreenshot } = require('../utils/mentionScreenshot');
const { sendIfEnabled }          = require('../utils/dmSettings');
const { maybeRepostStickyPanel } = require('../utils/stickyPanel');
const { checkPointAchievements } = require('../utils/achievements');
const { checkLevelRoles } = require('../utils/levelRoles');
const { findMatchingResponse } = require('../utils/autoResponder');
const { maybeHandleTextCommand } = require('../utils/textCommandHandler');
const { maybeHandleCustomCommand } = require('../utils/customCommandHandler');
const { checkCustomAutomod } = require('../utils/customAutomod');
const { fireTrigger: fireAutomation } = require('../utils/automationEngine');
const { handleAfk } = require('../utils/afkHandler');
const { checkSlowmodeSpam } = require('../utils/slowmodeAutomation');
const { handleStickyMessage } = require('../utils/stickyMessageHandler');
const { getConfig } = require('../utils/configResolver');
const { applyGuildBranding } = require('../utils/guildBranding');
const { handleProbotTransferMessage } = require('../utils/probotPayments');
const { logError } = require('../utils/errorTracking');
const { recordTicketActivity } = require('../utils/ticketInactivity');

const {
  EXCLUDED_CHANNEL_IDS,
  MESSAGES_PER_POINT,
  POINTS_LOG_CHANNEL_ID,
  COLOR_SUCCESS,
  COLOR_GOLD,
  OWNER_IDS,
  OWNER_PREFIX,
} = require('../utils/config');

// Lazy-load dmHandler to avoid circular dependencies
let _dmHandler = null;
function getDmHandler() {
  if (!_dmHandler) _dmHandler = require('./dmHandler');
  return _dmHandler;
}

async function onPointEarned(client, message) {
  const userData = getUser(message.author.id, message.guild.id);

  const pointsLogChannelId = getConfig(message.guild.id, 'POINTS_LOG_CHANNEL_ID') || POINTS_LOG_CHANNEL_ID;
  if (pointsLogChannelId && pointsLogChannelId !== '000000000000000000') {
    const logChannel = message.guild.channels.cache.get(pointsLogChannelId);
    if (logChannel) {
      const logEmbed = new EmbedBuilder()
        .setDescription(`⭐ <@${message.author.id}> كسب ${formatGainedPoints(1, message.guild.id)} نقطة عن طريق **الرسائل**!\n💰 الرصيد الحالي: **${userData.points}** نقطة`)
        .setTimestamp();
      applyGuildBranding(logEmbed, message.guild.id, { fallbackColor: COLOR_SUCCESS });
      logChannel.send({ embeds: [logEmbed] }).catch(() => {});
    }
  }

  const eligible = await checkPromotion(client, message.author.id, message.guild.id, userData.points);

  if (eligible) {
    const { currentTier, nextTier } = eligible;
    await sendIfEnabled(message.author, message.guild.id, {
      embeds: [new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle('🎉 أنت مؤهل للترقية!')
        .setDescription(
          `وصلت للنقاط المطلوبة للترقية من **${currentTier.name}** إلى **${nextTier.name}**!\n\n` +
          `استخدم \`/request-promotion\` في السيرفر لتقديم طلب ترقيتك.`
        )
        .addFields(
          { name: '⭐ نقاطك الحالية', value: `**${userData.points}**`, inline: true },
          { name: '🎯 المطلوب',        value: `**${currentTier.points_required}**`, inline: true },
        )
        .setFooter({ text: 'Lyrix Staff System' })
        .setTimestamp()],
    }); // لا يُرسل شيء لو العضو معطّل إشعارات الخاص (/settings dm)
  }

  await checkPointAchievements(message.author, message.guild.id, userData.points).catch(() => {});

  await checkLevelRoles(message.member, userData.points).catch(() => {});
}

module.exports = {
  name: 'messageCreate',

  async execute(message, client) {
    if (message.author.bot) {
      if (message.guild) {
        handleProbotTransferMessage(message, client)
          .catch(err => logError('ProbotPayments', err, { guildId: message.guild.id, channelId: message.channel?.id }));
      }
      return;
    }

    if (!message.guild) {
      if (OWNER_IDS.includes(message.author.id) && message.content.startsWith(OWNER_PREFIX)) {
        try {
          await getDmHandler().handleTextCommand(message, client);
        } catch (err) {
          console.error('[DM Panel]', err);
          message.channel.send('❌ صار خطأ أثناء تنفيذ الأمر.').catch(() => {});
        }
      }
      return;
    }

    const blockedByAutomod = await checkCustomAutomod(message).catch(err => {
      console.error('[CustomAutomod]', err);
      return false;
    });
    if (blockedByAutomod) return;

    recordTicketActivity(message);

    for (const q of require('../utils/questEngine').recordMessage(message)) {
      message.author.send({ content: `🏆 أكملت المهمة اليومية **${q.title}**${q.reward_points ? ` وحصلت على **${q.reward_points}** نقطة!` : '!'}` }).catch(() => {});
    }

    handleAfk(message).catch(err => console.error('[AFK]', err));

    checkSlowmodeSpam(message).catch(err => console.error('[SlowmodeAutomation]', err));

    handleStickyMessage(message).catch(err => console.error('[StickyMessage]', err));

    if (message.content.startsWith('!tag ')) {
      const tagName = message.content.slice(5).trim();
      if (tagName) {
        const { getCannedResponse } = require('../utils/database');
        const tag = getCannedResponse(message.guild.id, tagName);
        if (tag) {
          await message.channel.send({ content: tag.content }).catch(() => {});
          return;
        }
      }
    }

    const handledAsTextCommand = await maybeHandleTextCommand(message).catch(err => {
      console.error('[TextCommand]', err);
      return false;
    });
    if (handledAsTextCommand) return;

    const handledAsCustomCommand = await maybeHandleCustomCommand(message).catch(err => {
      console.error('[CustomCommand]', err);
      return false;
    });
    if (handledAsCustomCommand) return;

    if (isFeatureEnabled(message.guild.id, 'autoresponder')) {
      const autoResponse = findMatchingResponse(message.guild.id, message.content);
      if (autoResponse) {
        message.reply({ content: autoResponse.response, allowedMentions: { repliedUser: false } }).catch(() => {});
      }
    }

    if (message.member) fireAutomation(message.guild, message.member, 'message_keyword', { content: message.content, channelId: message.channel.id }).catch(() => {});

    checkMentionScreenshot(message, client).catch(err => console.error('[MentionScreenshot]', err));

    maybeRepostStickyPanel(message, client).catch(err => console.error('[StickyPanel]', err));

    if (getConfig(message.guild.id, 'TRACKING_CHANNEL_IDS').includes(message.channel.id)) {
      const { counted, earned } = handleLiveMessage(message);
      if (earned) await onPointEarned(client, message);
      return;
    }

    const excludedChannelIds = getConfig(message.guild.id, 'EXCLUDED_CHANNEL_IDS') || EXCLUDED_CHANNEL_IDS || [];
    if (excludedChannelIds.includes(message.channel.id)) return;
    if (!message.member) return;

    const { ALLOWED_ROLE_IDS } = require('../utils/config');
    const allowedRoleIds = getConfig(message.guild.id, 'ALLOWED_ROLE_IDS') || ALLOWED_ROLE_IDS || [];
    if (allowedRoleIds.length > 0) {
      const hasRole = message.member.roles.cache.some(r => allowedRoleIds.includes(r.id));
      if (!hasRole) return;
    }

    const earned = recordMessage(message.author.id, message.guild.id, MESSAGES_PER_POINT);
    if (earned) await onPointEarned(client, message);
  },
};
