const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const RadioChannels = require('./RadioChannels');
const { applyGuildBranding } = require('../guildBranding');

const BOT_NAME     = process.env.BOT_NAME     || 'Lyrix Bot';
const SUPPORT_URL  = process.env.SUPPORT_URL || undefined;
const FOOTER_TEXT  = process.env.FOOTER_TEXT  || '✨ Lyrix Bot';
const FOOTER_ICON  = process.env.FOOTER_ICON  || null;
const COLOR        = 0x1B6CA8;

const GROUP_LABELS = {
  quran:    '📖 تلاوة القرآن الكريم',
  azkar:    '🤲 الأذكار',
  tafseer:  '📚 التفسير',
  siyra:    '🌹 السيرة النبوية',
  ebthalat: '🎶 الابتهالات',
  lectures: '🎙️ محاضرات إسلامية',
};

function buildRadioEmbed(client, data) {
  const isOn    = data?.enabled === true;
  const url     = data?.url || null;
  const station = RadioChannels.find(r => r.value === url);

  const embed = new EmbedBuilder()
    .setColor(COLOR)
    .setAuthor({ name: `${BOT_NAME} | لوحة تحكم الراديو`, iconURL: client.user.displayAvatarURL({ size: 256 }), url: SUPPORT_URL })
    .setTitle('📻 راديو القرآن الكريم')
    .setDescription(isOn
      ? `> 🟢 **الراديو يعمل الآن**\n> 📡 **${station?.name || 'غير معروف'}**`
      : `> 🔴 **الراديو متوقف**\n> اختر محطة وابدأ الاستماع`)
    .setThumbnail(station?.img || client.user.displayAvatarURL({ size: 512 }))
    .addFields(
      { name: '📖 المحطة الحالية', value: station ? `**${station.name}**` : '`لا توجد محطة`', inline: true },
      { name: '🔊 الحالة',         value: isOn ? '`تشغيل ▶️`' : '`إيقاف ⏹️`',                  inline: true },
    )
    .setFooter({ text: FOOTER_TEXT, ...(FOOTER_ICON ? { iconURL: FOOTER_ICON } : {}) })
    .setTimestamp();

  if (data?.guildId) {
    applyGuildBranding(embed, data.guildId, { fallbackColor: COLOR, footer: FOOTER_TEXT });
  }

  // Build select menus per group
  const groups = {};
  for (const ch of RadioChannels) {
    if (!groups[ch.group]) groups[ch.group] = [];
    groups[ch.group].push(ch);
  }

  const components = [];
  for (const [group, channels] of Object.entries(groups)) {
    if (!channels.length || components.length >= 4) break;
    components.push(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`islamic_radio_select_${group}`)
        .setPlaceholder(GROUP_LABELS[group] || group)
        .addOptions(channels.slice(0, 25).map(ch => ({
          label:       ch.name.slice(0, 100),
          value:       ch.value.slice(0, 100),
          description: (ch.nameEn || '').slice(0, 100),
          emoji:       '📻',
          default:     ch.value === url,
        })))
    ));
  }

  components.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('islamic_radio_toggle')
      .setLabel(isOn ? 'إيقاف' : 'تشغيل').setEmoji(isOn ? '⏹️' : '▶️')
      .setStyle(isOn ? ButtonStyle.Danger : ButtonStyle.Success),
    new ButtonBuilder().setCustomId('islamic_radio_refresh')
      .setLabel('تحديث').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('islamic_radio_status')
      .setLabel('الحالة').setEmoji('ℹ️').setStyle(ButtonStyle.Secondary),
  ));

  return { embeds: [embed], components };
}

module.exports = { buildRadioEmbed, GROUP_LABELS };
