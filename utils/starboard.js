const { EmbedBuilder } = require('discord.js');
const { getStarboardPost, upsertStarboardPost, isFeatureEnabled } = require('./database');
const {
  STARBOARD_ENABLED, STARBOARD_EMOJI, STARBOARD_THRESHOLD, COLOR_GOLD,
} = require('./config');
const { getConfig } = require('./configResolver');
const { applyGuildBranding } = require('./guildBranding');

function emojiMatches(reactionEmoji) {
  const key = reactionEmoji.id ? `<:${reactionEmoji.name}:${reactionEmoji.id}>` : reactionEmoji.name;
  return key === STARBOARD_EMOJI;
}

function buildStarboardEmbed(message, starCount) {
  const embed = new EmbedBuilder()
    .setColor(COLOR_GOLD)
    .setAuthor({ name: message.author?.tag || 'عضو', iconURL: message.author?.displayAvatarURL?.({ dynamic: true }) })
    .setDescription(message.content || '*[بدون نص — مرفق فقط]*')
    .addFields({ name: '\u200B', value: `[الذهاب للرسالة الأصلية](${message.url})` })
    .setFooter({ text: `${STARBOARD_EMOJI} ${starCount} · #${message.channel.name}` })
    .setTimestamp(message.createdAt);

  const image = message.attachments.find(a => a.contentType?.startsWith('image/'));
  if (image) embed.setImage(image.url);

  applyGuildBranding(embed, message.guild.id, { fallbackColor: COLOR_GOLD, footer: `${STARBOARD_EMOJI} ${starCount} · #${message.channel.name}` });

  return embed;
}

async function checkStarboard(reaction, client) {
  const message = reaction.message;
  if (!isFeatureEnabled(message.guild.id, 'starboard')) return;
  const starboardChannelId = getConfig(message.guild.id, 'STARBOARD_CHANNEL_ID');
  if (!STARBOARD_ENABLED || !starboardChannelId) return;
  if (!emojiMatches(reaction.emoji)) return;
  if (message.channel.id === starboardChannelId) return; // تجاهل الريأكشن داخل الستاربورد نفسه

  const starCount = reaction.count || 0;
  const existing = getStarboardPost(message.id);

  if (starCount < STARBOARD_THRESHOLD) {
    if (existing) upsertStarboardPost(message.guild.id, message.id, message.channel.id, existing.starboard_message_id, starCount);
    return;
  }

  const starboardChannel = message.guild.channels.cache.get(starboardChannelId);
  if (!starboardChannel) return console.warn(`⚠️ [Starboard] القناة غير موجودة: ${starboardChannelId}`);

  const embed = buildStarboardEmbed(message, starCount);

  if (existing?.starboard_message_id) {
    // تحديث الرسالة الموجودة (عداد جديد)
    const sbMsg = await starboardChannel.messages.fetch(existing.starboard_message_id).catch(() => null);
    if (sbMsg) {
      await sbMsg.edit({ embeds: [embed] }).catch(() => {});
      upsertStarboardPost(message.guild.id, message.id, message.channel.id, existing.starboard_message_id, starCount);
      return;
    }
  }

  // نشر لأول مرة
  const sent = await starboardChannel.send({ content: `${STARBOARD_EMOJI} **${starCount}** — <#${message.channel.id}>`, embeds: [embed] }).catch(() => null);
  if (sent) upsertStarboardPost(message.guild.id, message.id, message.channel.id, sent.id, starCount);
}

module.exports = { checkStarboard };
