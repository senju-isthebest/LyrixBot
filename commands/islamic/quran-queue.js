const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getState, addToQueue, surahs, reciters } = require('../../utils/islamic/surahPlayer');

const FOOTER_TEXT = process.env.FOOTER_TEXT || '✨ Lyrix Bot';

module.exports = {
  data: new SlashCommandBuilder()
    .setName('quran-queue')
    .setDescription('📋 إدارة قائمة انتظار التلاوة')
    .addSubcommand(s => s
      .setName('view').setDescription('📋 عرض قائمة الانتظار الحالية'))
    .addSubcommand(s => s
      .setName('add')
      .setDescription('➕ إضافة سورة أو عدة سور للقائمة')
      .addStringOption(o => o
        .setName('surahs')
        .setDescription('أرقام السور مفصولة بفواصل (مثال: 18,36,67)')
        .setRequired(true)
      )
    )
    .addSubcommand(s => s.setName('clear').setDescription('🗑️ تفريغ قائمة الانتظار')),

  async execute(interaction, client) {
    const sub     = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const state   = getState(guildId);

    if (!state) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xED4245)
          .setDescription('❌ لا يوجد تلاوة نشطة حالياً. استخدم `/play-quran` أولاً.')
          .setFooter({ text: FOOTER_TEXT })],
        ephemeral: true,
      });
    }

    if (sub === 'view') {
      const currentSurah = surahs.find(s => s.number === state.surahNum);
      const queueLines   = state.queue.length > 0
        ? state.queue.map((n, i) => {
            const s = surahs.find(x => x.number === n);
            return `\`${i + 1}.\` **${s?.nameAr || n}** — ${s?.nameEn || ''} (${s?.ayahs || '?'} آية)`;
          }).join('\n')
        : '> قائمة الانتظار فارغة';

      const embed = new EmbedBuilder()
        .setColor(0x1DB954)
        .setTitle('📋 قائمة انتظار التلاوة')
        .addFields(
          { name: '▶️ يعزف الآن', value: `**${currentSurah?.nameAr || state.surahNum}** • ${state.reciter.nameAr}`, inline: false },
          { name: `📋 في الانتظار (${state.queue.length})`, value: queueLines, inline: false },
        )
        .setFooter({ text: FOOTER_TEXT });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'add') {
      const raw  = interaction.options.getString('surahs');
      const nums = raw.split(/[,،\s]+/).map(n => parseInt(n)).filter(n => n >= 1 && n <= 114);
      if (!nums.length) return interaction.reply({ content: '❌ أرقام غير صالحة.', ephemeral: true });

      addToQueue(guildId, nums);
      const names = nums.map(n => surahs.find(s => s.number === n)?.nameAr || n).join('، ');
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0x2ECC71)
          .setDescription(`✅ تمت إضافة **${nums.length}** سورة للقائمة:\n${names}`)
          .setFooter({ text: FOOTER_TEXT })],
        ephemeral: true,
      });
    }

    if (sub === 'clear') {
      state.queue = [];
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xF39C12)
          .setDescription('🗑️ تم تفريغ قائمة الانتظار.')
          .setFooter({ text: FOOTER_TEXT })],
        ephemeral: true,
      });
    }
  },
};
