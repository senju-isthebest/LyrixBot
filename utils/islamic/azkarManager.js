const { EmbedBuilder } = require('discord.js');
const azkarData = require('./azkar.json');
const { applyGuildBranding } = require('../guildBranding');

const FOOTER_TEXT = process.env.FOOTER_TEXT || '✨ Lyrix Bot';
const FOOTER_ICON = process.env.FOOTER_ICON || null;

/** Rolling index per guildId+category */
const azkarIndex = new Map();

const CAT_META = {
  'أذكار الصباح':                    { color: '#F39C12', emoji: '🌅' },
  'أذكار المساء':                    { color: '#8E44AD', emoji: '🌆' },
  'أذكار النوم':                      { color: '#2C3E50', emoji: '🌙' },
  'أذكار الاستيقاظ من النوم':         { color: '#F1C40F', emoji: '☀️' },
  'الأذكار بعد السلام من الصلاة':     { color: '#27AE60', emoji: '🕌' },
  'الاستغفار و التوبة':               { color: '#3498DB', emoji: '🙏' },
};

function getNextZekr(key, category = 'all') {
  const pool = category === 'all' ? azkarData : azkarData.filter(z => z.category === category);
  if (!pool.length) return null;
  const idx = (azkarIndex.get(key) || 0) % pool.length;
  azkarIndex.set(key, idx + 1);
  return pool[idx];
}

function buildAzkarEmbed(client, zekr, guildId = null) {
  const meta    = CAT_META[zekr.category] || { color: '#27AE60', emoji: '🤲' };
  const repeat  = zekr.count && zekr.count !== '1' ? `\n\n🔁 **تُقال:** ${zekr.count} مرة` : '';
  const footer  = { text: FOOTER_TEXT, ...(FOOTER_ICON ? { iconURL: FOOTER_ICON } : {}) };

  const embed = new EmbedBuilder()
    .setColor(meta.color)
    .setAuthor({ name: `${meta.emoji} ${zekr.category}`, iconURL: client.user.displayAvatarURL({ size: 256 }) })
    .setDescription(
      `\`\`\`\n${zekr.zekr}\n\`\`\`` +
      (zekr.description ? `\n> 💡 ${zekr.description}` : '') +
      repeat
    )
    .setFooter(footer)
    .setTimestamp();

  if (guildId) applyGuildBranding(embed, guildId, { fallbackColor: meta.color, footer: FOOTER_TEXT });

  return embed;
}

async function scheduleAzkar(client, guild, data) {
  if (client.Azkar.has(guild.id)) {
    clearInterval(client.Azkar.get(guild.id));
    client.Azkar.delete(guild.id);
  }
  if (!data?.channelId || !data?.enabled) return;

  const intervalMs = (data.intervalMinutes || 60) * 60 * 1000;

  const sendNext = async () => {
    try {
      const fresh = client.islamicDB.get(`${guild.id}_azkar`);
      if (!fresh?.enabled || !fresh?.channelId) {
        clearInterval(client.Azkar.get(guild.id));
        client.Azkar.delete(guild.id);
        return;
      }
      const channel = guild.channels.cache.get(fresh.channelId);
      if (!channel) return;
      const zekr = getNextZekr(`${guild.id}_${fresh.category}`, fresh.category || 'all');
      if (!zekr) return;
      await channel.send({ embeds: [buildAzkarEmbed(client, zekr, guild.id)] });
    } catch (e) { console.log(`[Azkar] ${guild.name}:`, e.message); }
  };

  await sendNext();
  const iv = setInterval(sendNext, intervalMs);
  client.Azkar.set(guild.id, iv);
}

module.exports = { scheduleAzkar, buildAzkarEmbed, getNextZekr };
