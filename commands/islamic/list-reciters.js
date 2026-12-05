const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { reciters } = require('../../utils/islamic/surahPlayer');
const { applyGuildBranding } = require('../../utils/guildBranding');

const FOOTER_TEXT = process.env.FOOTER_TEXT || '✨ Lyrix Bot';
const PER_PAGE    = 10;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('list-reciters')
    .setDescription('📋 عرض قائمة بجميع القراء المتاحين مع معلوماتهم')
    .addStringOption(o => o
      .setName('filter')
      .setDescription('فلترة حسب الرواية')
      .setRequired(false)
      .addChoices(
        { name: 'حفص عن عاصم',  value: 'حفص' },
        { name: 'ورش عن نافع',  value: 'ورش' },
        { name: 'الكل',         value: 'all' },
      )
    )
    .addIntegerOption(o => o.setName('page').setDescription('رقم الصفحة').setMinValue(1).setRequired(false)),

  async execute(interaction, client) {
    const filter = interaction.options.getString('filter') || 'all';
    const page   = (interaction.options.getInteger('page') || 1) - 1;

    const list    = filter === 'all' ? reciters : reciters.filter(r => r.rewaya.includes(filter));
    const total   = list.length;
    const pages   = Math.ceil(total / PER_PAGE);
    const current = list.slice(page * PER_PAGE, (page + 1) * PER_PAGE);

    const lines = current.map((r, i) => {
      const idx    = page * PER_PAGE + i + 1;
      const stream = r.stream ? '📻' : '';
      return `\`${String(idx).padStart(2, '0')}.\` **${r.nameAr}**\n> ${r.nameEn} • ${r.rewaya} ${stream}`;
    }).join('\n\n');

    const embed = new EmbedBuilder()
      .setColor(0x1B6CA8)
      .setAuthor({
        name:    'قائمة القراء المتاحين',
        iconURL: client.user.displayAvatarURL({ size: 256 }),
        url:     process.env.SUPPORT_URL || undefined,
      })
      .setTitle(`🎙️ قراء القرآن الكريم — ${total} قارئ`)
      .setDescription(lines || 'لا يوجد قراء في هذا الفلتر.')
      .addFields({
        name:  '💡 كيفية الاستخدام',
        value: 'استخدم `/play-quran` واكتب اسم القارئ في خانة **reciter** — يدعم الاكتمال التلقائي!',
      })
      .setFooter({ text: `${FOOTER_TEXT} • صفحة ${page + 1} من ${pages} • 📻 = يدعم البث المباشر` })
      .setTimestamp();

    applyGuildBranding(embed, interaction.guild.id, { fallbackColor: 0x1B6CA8, footer: `${FOOTER_TEXT} • صفحة ${page + 1} من ${pages} • 📻 = يدعم البث المباشر` });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`reciters_page_${page - 1}`)
        .setEmoji('⬅️').setLabel('السابق')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page === 0),
      new ButtonBuilder()
        .setCustomId(`reciters_page_${page + 1}`)
        .setEmoji('➡️').setLabel('التالي')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page >= pages - 1),
    );

    await interaction.reply({ embeds: [embed], components: [row], ephemeral: false });
  },
};
