const cache = new Map();
const MAX_AGE_MS = 5 * 60 * 1000; // ما نعرض سنايب أقدم من 5 دقايق

function recordDeletedMessage(message) {
  if (!message.guild || message.author?.bot) return;
  if (!message.content && message.attachments?.size === 0) return;

  cache.set(message.channel.id, {
    content: message.content || '(رسالة بدون نص — ممكن مرفق)',
    authorTag: message.author?.tag || 'غير معروف',
    authorId: message.author?.id || null,
    avatarURL: message.author?.displayAvatarURL?.() || null,
    timestamp: Date.now(),
  });
}

function getSnipe(channelId) {
  const entry = cache.get(channelId);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > MAX_AGE_MS) {
    cache.delete(channelId);
    return null;
  }
  return entry;
}

module.exports = { recordDeletedMessage, getSnipe };
