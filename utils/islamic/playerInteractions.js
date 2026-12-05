const {
  getState, pausePlayer, resumePlayer, stopPlayer,
  setVolume, toggleLoop, shuffleQueue, addToQueue, playSurah,
  buildNowPlayingEmbed, buildControls, buildVolumeRow,
  surahs, reciters,
} = require('./surahPlayer');

const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { applyGuildBranding } = require('../guildBranding');

const FOOTER_TEXT = process.env.FOOTER_TEXT || '✨ Lyrix Bot';

async function handlePlayerInteraction(interaction, client) {
  const id      = interaction.customId;
  const guildId = interaction.guildId;

  if (id.startsWith('reciters_page_')) {
    const page = parseInt(id.replace('reciters_page_', ''));
    return require('../../commands/islamic/list-reciters').execute(
      Object.assign(interaction, { options: { getString: () => 'all', getInteger: () => page + 1 } }),
      client
    );
  }

  const state = getState(guildId);
  if (!state) {
    return interaction.reply({ content: '❌ لا يوجد تلاوة نشطة.', ephemeral: true });
  }

  // Helper: update the now-playing panel
  async function updatePanel() {
    const fresh = getState(guildId);
    if (!fresh) return;
    try {
      await interaction.update({
        embeds:     [buildNowPlayingEmbed(client, fresh, interaction.guild.name, interaction.guild.id)],
        components: [buildControls(fresh), buildVolumeRow(fresh)],
      });
    } catch (_) {
      try {
        await interaction.editReply({
          embeds:     [buildNowPlayingEmbed(client, fresh, interaction.guild.name, interaction.guild.id)],
          components: [buildControls(fresh), buildVolumeRow(fresh)],
        });
      } catch (__) {}
    }
  }

  if (id === 'quran_pause_resume') {
    if (state.paused) resumePlayer(guildId);
    else              pausePlayer(guildId);
    return updatePanel();
  }

  if (id === 'quran_stop') {
    stopPlayer(guildId);
    const embed = new EmbedBuilder()
      .setColor(0xED4245)
      .setTitle('⏹️ تم إيقاف التلاوة')
      .setDescription('> شكراً على استخدامك مشغل القرآن الكريم.\n> استخدم `/play-quran` لبدء تلاوة جديدة.')
      .setFooter({ text: FOOTER_TEXT });
    applyGuildBranding(embed, interaction.guild.id, { fallbackColor: 0xED4245, footer: FOOTER_TEXT });
    return interaction.update({ embeds: [embed], components: [] });
  }

  if (id === 'quran_loop') {
    toggleLoop(guildId);
    return updatePanel();
  }

  if (id === 'quran_vol_down') {
    const cur = Math.round((state.volume || 1) * 100);
    setVolume(guildId, Math.max(10, cur - 10));
    return updatePanel();
  }

  if (id === 'quran_vol_up') {
    const cur = Math.round((state.volume || 1) * 100);
    setVolume(guildId, Math.min(200, cur + 10));
    return updatePanel();
  }

  if (id === 'quran_shuffle') {
    shuffleQueue(guildId);
    await updatePanel();
    return interaction.followUp({ content: '🔀 تم خلط قائمة الانتظار!', ephemeral: true }).catch(() => {});
  }

  if (id === 'quran_queue_view') {
    const currentSurah = surahs.find(s => s.number === state.surahNum);
    const lines = state.queue.length > 0
      ? state.queue.map((n, i) => {
          const s = surahs.find(x => x.number === n);
          return `\`${i + 1}.\` **${s?.nameAr || n}** — ${s?.nameEn || ''}`;
        }).join('\n')
      : '> قائمة الانتظار فارغة';

    const embed = new EmbedBuilder()
      .setColor(0x1B6CA8)
      .setTitle('📋 قائمة انتظار التلاوة')
      .addFields(
        { name: '▶️ الآن',        value: `**${currentSurah?.nameAr || state.surahNum}**`, inline: true },
        { name: '🎙️ القارئ',      value: state.reciter.nameAr,                             inline: true },
        { name: `📋 (${state.queue.length})`, value: lines, inline: false },
      )
      .setFooter({ text: FOOTER_TEXT });
    return interaction.reply({ embeds: [embed], ephemeral: true });
  }

  if (id === 'quran_add_next') {
    // Show a select menu of 25 surahs to pick from
    const nextNum = (state.surahNum % 114) + 1;
    const options = surahs
      .slice(nextNum - 1, nextNum + 24)
      .map(s => ({
        label:       `${s.number}. ${s.nameAr}`.slice(0, 100),
        value:       String(s.number),
        description: `${s.nameEn} • ${s.ayahs} آية`.slice(0, 100),
      }));

    const select = new StringSelectMenuBuilder()
      .setCustomId('quran_add_select')
      .setPlaceholder('اختر سورة لإضافتها للقائمة')
      .setMinValues(1)
      .setMaxValues(Math.min(10, options.length))
      .addOptions(options);

    return interaction.reply({
      content:    '➕ اختر السور التي تريد إضافتها لقائمة الانتظار:',
      components: [new ActionRowBuilder().addComponents(select)],
      ephemeral:  true,
    });
  }

  if (id === 'quran_add_select') {
    const nums = interaction.values.map(v => parseInt(v));
    addToQueue(guildId, nums);
    const names = nums.map(n => surahs.find(s => s.number === n)?.nameAr || n).join('، ');
    return interaction.update({
      content:    `✅ تم إضافة: **${names}** للقائمة!`,
      components: [],
    });
  }

  if (id === 'quran_next') {
    if (state.queue.length === 0) {
      return interaction.reply({ content: '❌ قائمة الانتظار فارغة.', ephemeral: true });
    }
    await interaction.deferUpdate().catch(() => {});
    const nextNum     = state.queue.shift();
    const voiceChId   = state.connection?.joinConfig?.channelId;
    const voiceChannel = interaction.guild.channels.cache.get(voiceChId) || interaction.member.voice?.channel;
    if (!voiceChannel) return;
    const result = await playSurah(client, voiceChannel, state.reciter, nextNum, { ...state, queue: state.queue });
    if (result.success) {
      result.state.messageId     = state.messageId;
      result.state.textChannelId = state.textChannelId;
      await updatePanel();
    }
    return;
  }

  if (id === 'quran_prev') {
    await interaction.deferUpdate().catch(() => {});
    const prevNum      = Math.max(1, state.surahNum - 1);
    const voiceChId    = state.connection?.joinConfig?.channelId;
    const voiceChannel = interaction.guild.channels.cache.get(voiceChId) || interaction.member.voice?.channel;
    if (!voiceChannel) return;
    const result = await playSurah(client, voiceChannel, state.reciter, prevNum, { ...state });
    if (result.success) {
      result.state.messageId     = state.messageId;
      result.state.textChannelId = state.textChannelId;
      await updatePanel();
    }
    return;
  }
}

module.exports = { handlePlayerInteraction };
