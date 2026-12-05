const { SlashCommandBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { parseDurationToMs } = require('../utils/timeParser');
const { createPoll, setPollMessage, getPoll, getPollResults } = require('../utils/database');
const { buildPollButtons, buildPollEmbed } = require('../utils/pollHandler');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('poll')
    .setDescription('📊 أنشئ استطلاع رأي')
    .addStringOption(o => o.setName('question').setDescription('السؤال').setRequired(true))
    .addStringOption(o => o.setName('options').setDescription('الخيارات مفصولة بفواصل (حد أقصى 5)').setRequired(true))
    .addStringOption(o => o.setName('duration').setDescription('مدة الاستطلاع (مثال: 1h, 1d) — اتركه فارغ لاستطلاع مفتوح').setRequired(false)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    const question = interaction.options.getString('question').trim().slice(0, 200);
    const rawOptions = interaction.options.getString('options');
    const options = rawOptions.split(',').map(o => o.trim()).filter(Boolean).slice(0, 5);

    if (options.length < 2) {
      return interaction.reply({ content: t('poll.needTwoOptions'), ephemeral: true });
    }

    let endsAt = null;
    const durationStr = interaction.options.getString('duration');
    if (durationStr) {
      const ms = parseDurationToMs(durationStr);
      if (!ms) return interaction.reply({ content: t('poll.invalidDuration'), ephemeral: true });
      endsAt = Date.now() + ms;
    }

    await interaction.deferReply({ ephemeral: true });

    const pollId = createPoll(interaction.guildId, interaction.channel.id, question, options, interaction.user.id, endsAt);
    const poll = getPoll(pollId);
    const results = getPollResults(pollId, options.length);

    const embed = buildPollEmbed(poll, results);
    const buttons = buildPollButtons(pollId, options.length);
    const msg = await interaction.channel.send({ embeds: [embed], components: [buttons] });
    setPollMessage(pollId, msg.id);

    await interaction.editReply({ content: t('poll.created', { id: pollId }) });
  },
};
