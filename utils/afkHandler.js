const { getAfk, clearAfk } = require('./database');

const mentionCooldown = new Map(); // key: guildId:channelId:afkUserId -> timestamp
const COOLDOWN_MS = 60_000;

async function handleAfk(message) {
  if (!message.guild || message.author.bot) return;

  const authorAfk = getAfk(message.guild.id, message.author.id);
  if (authorAfk) {
    clearAfk(message.guild.id, message.author.id);
    message.reply({ content: `👋 رجعت! تم إلغاء حالة الـ AFK.`, allowedMentions: { repliedUser: false } })
      .then(m => setTimeout(() => m.delete().catch(() => {}), 6000))
      .catch(() => {});
  }

  if (message.mentions.users.size === 0) return;

  for (const [, user] of message.mentions.users) {
    if (user.bot || user.id === message.author.id) continue;
    const afk = getAfk(message.guild.id, user.id);
    if (!afk) continue;

    const key = `${message.guild.id}:${message.channel.id}:${user.id}`;
    const last = mentionCooldown.get(key) || 0;
    if (Date.now() - last < COOLDOWN_MS) continue;
    mentionCooldown.set(key, Date.now());

    message.reply({
      content: `💤 ${user} حالياً AFK — **${afk.reason}**`,
      allowedMentions: { repliedUser: false, users: [] },
    }).catch(() => {});
  }
}

module.exports = { handleAfk };
