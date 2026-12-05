const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { botT } = require('../../utils/botI18n');
const { getState, playSurah, surahs, buildNowPlayingEmbed, buildControls, buildVolumeRow } = require('../../utils/islamic/surahPlayer');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('quran-skip')
    .setDescription('⏭️ تخطي السورة الحالية والانتقال للتالية في القائمة'),

  async execute(interaction, client) {
    const t = (key, vars) => botT(interaction, key, vars);
    await interaction.deferReply();
    const guildId = interaction.guildId;
    const state   = getState(guildId);
    if (!state) return interaction.editReply({ content: t('islamic.noActiveRecitation'), ephemeral: true });
    if (state.queue.length === 0) return interaction.editReply({ content: t('islamic.queueEmpty'), ephemeral: true });

    const nextNum    = state.queue.shift();
    const voiceCh    = interaction.guild.channels.cache.get(state.connection?.joinConfig?.channelId);
    const voiceChId  = state.connection?.joinConfig?.channelId;
    const voiceChannel = interaction.guild.channels.cache.get(voiceChId) || interaction.member.voice?.channel;

    if (!voiceChannel) return interaction.editReply({ content: t('islamic.voiceNotFound'), ephemeral: true });

    const result = await playSurah(client, voiceChannel, state.reciter, nextNum, { ...state, queue: state.queue });
    if (!result.success) return interaction.editReply({ content: result.error });

    const msg = await interaction.editReply({
      embeds:     [buildNowPlayingEmbed(client, result.state, interaction.guild.name, interaction.guild.id)],
      components: [buildControls(result.state), buildVolumeRow(result.state)],
    });
    result.state.messageId     = msg.id;
    result.state.textChannelId = interaction.channelId;
  },
};
