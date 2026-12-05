const { EmbedBuilder } = require('discord.js');
const { getStickyMessage, updateStickyLastMessage } = require('./database');
const { COLOR_PRIMARY } = require('./config');
const { applyGuildBranding } = require('./guildBranding');

const lastRepost = new Map(); // channelId -> timestamp
const COOLDOWN_MS = 15_000;

async function handleStickyMessage(message) {
  if (!message.guild || message.author.bot) return;

  const sticky = getStickyMessage(message.channel.id);
  if (!sticky) return;

  const last = lastRepost.get(message.channel.id) || 0;
  if (Date.now() - last < COOLDOWN_MS) return;
  lastRepost.set(message.channel.id, Date.now());

  // احذف النسخة القديمة (لو موجودة)
  if (sticky.last_message_id) {
    const oldMsg = await message.channel.messages.fetch(sticky.last_message_id).catch(() => null);
    if (oldMsg) await oldMsg.delete().catch(() => {});
  }

  const embed = new EmbedBuilder().setColor(COLOR_PRIMARY).setDescription(sticky.content).setFooter({ text: '📌 رسالة لاصقة' });
  applyGuildBranding(embed, message.guild.id, { fallbackColor: COLOR_PRIMARY, footer: '📌 رسالة لاصقة' });
  const newMsg = await message.channel.send({ embeds: [embed] }).catch(() => null);
  if (newMsg) updateStickyLastMessage(sticky.id, newMsg.id);
}

module.exports = { handleStickyMessage };
