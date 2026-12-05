const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const {
  playSurah, findReciter, findSurah,
  buildNowPlayingEmbed, buildControls, buildVolumeRow,
  reciters, surahs,
} = require('../../utils/islamic/surahPlayer');
const { applyGuildBranding } = require('../../utils/guildBranding');

const FOOTER_TEXT = process.env.FOOTER_TEXT || '✨ Lyrix Bot';

module.exports = {
  data: new SlashCommandBuilder()
    .setName('play-quran')
    .setDescription('📖 شغّل سورة قرآنية بصوت أي قارئ مشهور')

    .addStringOption(o => o
      .setName('reciter')
      .setDescription('اسم القارئ (عربي أو إنجليزي) — ابحث بالاسم')
      .setRequired(true)
      .setAutocomplete(true)
    )
    .addStringOption(o => o
      .setName('surah')
      .setDescription('اسم أو رقم السورة — ابحث بالاسم أو الرقم')
      .setRequired(true)
      .setAutocomplete(true)
    )
    .addIntegerOption(o => o
      .setName('volume')
      .setDescription('مستوى الصوت (10–200، الافتراضي: 100)')
      .setMinValue(10)
      .setMaxValue(200)
      .setRequired(false)
    )
    .addBooleanOption(o => o
      .setName('loop')
      .setDescription('تكرار السورة تلقائياً؟')
      .setRequired(false)
    )
    .addStringOption(o => o
      .setName('queue')
      .setDescription('إضافة سور للقائمة بعد هذه السورة (أرقام مفصولة بفواصل، مثال: 18,36,67)')
      .setRequired(false)
    ),

  async autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    const query   = focused.value.toLowerCase().trim();

    if (focused.name === 'reciter') {
      const matches = reciters
        .filter(r =>
          !query ||
          r.nameAr.includes(query) ||
          r.nameEn.toLowerCase().includes(query) ||
          r.tags.some(t => t.toLowerCase().includes(query))
        )
        .slice(0, 25)
        .map(r => ({
          name:  `${r.nameAr} — ${r.rewaya}`.slice(0, 100),
          value: r.id,
        }));
      return interaction.respond(matches);
    }

    if (focused.name === 'surah') {
      const num = parseInt(query);
      const matches = surahs
        .filter(s =>
          !query ||
          (!isNaN(num) && s.number === num) ||
          s.nameAr.includes(query) ||
          s.nameEn.toLowerCase().includes(query) ||
          String(s.number).startsWith(query)
        )
        .slice(0, 25)
        .map(s => ({
          name:  `${s.number}. ${s.nameAr} — ${s.nameEn} (${s.ayahs} آية)`.slice(0, 100),
          value: String(s.number),
        }));
      return interaction.respond(matches);
    }
  },

  async execute(interaction, client) {
    await interaction.deferReply();

    const reciterId = interaction.options.getString('reciter');
    const reciter   = reciters.find(r => r.id === reciterId) || findReciter(reciterId);
    if (!reciter) {
      const embed = new EmbedBuilder()
        .setColor(0xED4245)
        .setTitle('❌ لم يُعثر على القارئ')
        .setDescription(`> لم أجد القارئ: **${reciterId}**\n\nجرّب البحث باسمه في الاكتمال التلقائي أو استخدم \`/list-reciters\` لرؤية القائمة الكاملة.`)
        .setFooter({ text: FOOTER_TEXT });
      applyGuildBranding(embed, interaction.guild.id, { fallbackColor: 0xED4245, footer: FOOTER_TEXT });
      return interaction.editReply({ embeds: [embed] });
    }

    const surahQuery = interaction.options.getString('surah');
    const surahNum   = parseInt(surahQuery);
    const surah      = surahs.find(s => s.number === surahNum) || findSurah(surahQuery);
    if (!surah) {
      const embed = new EmbedBuilder()
        .setColor(0xED4245)
        .setTitle('❌ لم يُعثر على السورة')
        .setDescription(`> لم أجد السورة: **${surahQuery}**\n\nأدخل رقم السورة (1–114) أو اسمها بالعربي أو الإنجليزي.`)
        .setFooter({ text: FOOTER_TEXT });
      applyGuildBranding(embed, interaction.guild.id, { fallbackColor: 0xED4245, footer: FOOTER_TEXT });
      return interaction.editReply({ embeds: [embed] });
    }

    const voiceChannel = interaction.member.voice?.channel;
    if (!voiceChannel) {
      const embed = new EmbedBuilder()
        .setColor(0xED4245)
        .setTitle('❌ يجب أن تكون في قناة صوتية')
        .setDescription('> انضم إلى قناة صوتية أولاً ثم أعد المحاولة.')
        .setFooter({ text: FOOTER_TEXT });
      applyGuildBranding(embed, interaction.guild.id, { fallbackColor: 0xED4245, footer: FOOTER_TEXT });
      return interaction.editReply({ embeds: [embed] });
    }

    const volume    = interaction.options.getInteger('volume') || 100;
    const loop      = interaction.options.getBoolean('loop')   || false;
    const queueRaw  = interaction.options.getString('queue')   || '';
    const queueNums = queueRaw
      ? queueRaw.split(/[,،\s]+/).map(n => parseInt(n)).filter(n => n >= 1 && n <= 114)
      : [];

    const loadingEmbed = new EmbedBuilder()
      .setColor(0x1DB954)
      .setTitle('⏳ جاري الاتصال وتحضير التلاوة...')
      .setDescription(`> **${surah.nameAr}** • بصوت **${reciter.nameAr}**\n> يرجى الانتظار...`)
      .setThumbnail(reciter.photo)
      .setFooter({ text: FOOTER_TEXT });
    applyGuildBranding(loadingEmbed, interaction.guild.id, { fallbackColor: 0x1DB954, footer: FOOTER_TEXT });

    const loadMsg = await interaction.editReply({ embeds: [loadingEmbed] });

    const result = await playSurah(client, voiceChannel, reciter, surah.number, {
      queue:         queueNums,
      loop,
      volume:        volume / 100,
      textChannelId: interaction.channelId,
      messageId:     loadMsg.id,
    });

    if (!result.success) {
      const embed = new EmbedBuilder()
        .setColor(0xED4245)
        .setTitle('❌ فشل التشغيل')
        .setDescription(result.error || 'حدث خطأ غير متوقع.')
        .setFooter({ text: FOOTER_TEXT });
      applyGuildBranding(embed, interaction.guild.id, { fallbackColor: 0xED4245, footer: FOOTER_TEXT });
      return interaction.editReply({ embeds: [embed] });
    }

    const nowPlayingEmbed = buildNowPlayingEmbed(client, result.state, interaction.guild.name, interaction.guild.id);
    const controls        = buildControls(result.state);
    const volRow          = buildVolumeRow(result.state);

    const panel = await interaction.editReply({
      embeds:     [nowPlayingEmbed],
      components: [controls, volRow],
    });

    // Save message reference back into state
    const st = result.state;
    st.messageId     = panel.id;
    st.textChannelId = interaction.channelId;

    // Refresh panel every 15 seconds while playing
    const refreshInterval = setInterval(async () => {
      const currentState = require('../../utils/islamic/surahPlayer').getState(interaction.guildId);
      if (!currentState) { clearInterval(refreshInterval); return; }
      try {
        const msg = await interaction.channel.messages.fetch(panel.id).catch(() => null);
        if (!msg) { clearInterval(refreshInterval); return; }
        await msg.edit({
          embeds:     [buildNowPlayingEmbed(client, currentState, interaction.guild.name, interaction.guild.id)],
          components: [buildControls(currentState), buildVolumeRow(currentState)],
        });
      } catch (_) { clearInterval(refreshInterval); }
    }, 15_000);
  },
};
