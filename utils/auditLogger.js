const { EmbedBuilder } = require('discord.js');
const { logServerEvent, getAuditLogSettings } = require('./database');
const { applyGuildBranding } = require('./guildBranding');
const { botT } = require('./botI18n');

const EVENT_META = {
  member_join:     { emoji: '📥', label: 'انضمام عضو',        color: 0x2ee6a8 },
  member_leave:    { emoji: '📤', label: 'مغادرة عضو',        color: 0xff5470 },
  message_delete:  { emoji: '🗑️', label: 'حذف رسالة',         color: 0xff5470 },
  message_edit:    { emoji: '✏️', label: 'تعديل رسالة',        color: 0xffd166 },
  channel_create:  { emoji: '➕', label: 'إنشاء قناة',         color: 0x2ee6a8 },
  channel_delete:  { emoji: '➖', label: 'حذف قناة',           color: 0xff5470 },
  channel_update:  { emoji: '🔧', label: 'تعديل قناة',         color: 0xffd166 },
  role_create:     { emoji: '🎭', label: 'إنشاء رتبة',         color: 0x2ee6a8 },
  role_delete:     { emoji: '🎭', label: 'حذف رتبة',           color: 0xff5470 },
  role_update:     { emoji: '🎭', label: 'تعديل رتبة',         color: 0xffd166 },
  ban_add:         { emoji: '🔨', label: 'حظر',                color: 0xff5470 },
  ban_remove:      { emoji: '✅', label: 'فك حظر',             color: 0x2ee6a8 },
};

function eventLabel(guildId, eventType, meta) {
  const text = botT(guildId, `audit.event.${eventType}`);
  return text.startsWith('audit.event.') ? meta.label : text;
}

async function logEvent(guild, eventType, { actorId = null, targetId = null, fields = [], description = null } = {}) {
  try {
    logServerEvent(guild.id, eventType, actorId, targetId, { description, fields });

    const settings = getAuditLogSettings(guild.id);
    if (!settings.channelId || !settings.enabledEvents.includes(eventType)) return;

    const channel = guild.channels.cache.get(settings.channelId);
    if (!channel) return;

    const meta = EVENT_META[eventType] || { emoji: '📋', label: eventType, color: 0x5865f2 };
    const embed = new EmbedBuilder()
      .setTitle(`${meta.emoji} ${eventLabel(guild.id, eventType, meta)}`)
      .setTimestamp();
    applyGuildBranding(embed, guild.id, { fallbackColor: meta.color });

    if (description) embed.setDescription(description);
    if (fields.length > 0) embed.addFields(fields);

    await channel.send({ embeds: [embed] }).catch(() => {});
  } catch (err) {
    console.error(`[AuditLog:${eventType}]`, err.message);
  }
}

module.exports = { logEvent, EVENT_META };
