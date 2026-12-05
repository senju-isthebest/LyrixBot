const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getPoll, votePoll, getPollResults, closePoll, getDuePolls } = require('./database');
const { COLOR_PRIMARY, COLOR_ERROR } = require('./config');
const { applyGuildBranding } = require('./guildBranding');

const OPTION_EMOJIS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];

function buildPollButtons(pollId, optionCount, disabled = false) {
  const row = new ActionRowBuilder();
  for (let i = 0; i < optionCount; i++) {
    row.addComponents(
      new ButtonBuilder().setCustomId(`poll_vote_${pollId}_${i}`).setLabel(OPTION_EMOJIS[i]).setStyle(ButtonStyle.Secondary).setDisabled(disabled),
    );
  }
  return row;
}

function buildPollEmbed(poll, results, closed = false) {
  const totalVotes = results.reduce((a, b) => a + b, 0);
  const lines = poll.options.map((opt, i) => {
    const count = results[i] || 0;
    const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
    const barLength = Math.round(pct / 5); // شريط من 20 خانة
    const bar = '█'.repeat(barLength) + '░'.repeat(20 - barLength);
    return `${OPTION_EMOJIS[i]} **${opt}**\n\`${bar}\` ${count} (${pct}%)`;
  });

  const embed = new EmbedBuilder()
    .setTitle(`📊 ${poll.question}`)
    .setDescription(lines.join('\n\n'))
    .setTimestamp();
  return applyGuildBranding(embed, poll.guild_id, {
    fallbackColor: closed ? COLOR_ERROR : COLOR_PRIMARY,
    footer: closed ? `مغلق · ${totalVotes} صوت` : `استطلاع #${poll.id} · ${totalVotes} صوت`,
  });
}

async function handlePollVote(interaction) {
  const parts = interaction.customId.split('_'); // ['poll','vote', pollId, optionIndex]
  const pollId = parseInt(parts[2], 10);
  const optionIndex = parseInt(parts[3], 10);

  const poll = getPoll(pollId);
  if (!poll || poll.guild_id !== interaction.guild.id || poll.status !== 'active') {
    return interaction.reply({ content: '❌ هذا الاستطلاع مغلق أو غير موجود.', ephemeral: true });
  }

  votePoll(pollId, interaction.user.id, optionIndex);
  const results = getPollResults(pollId, poll.options.length);
  const embed = buildPollEmbed(poll, results);

  await interaction.update({ embeds: [embed] }).catch(() => {});
}

async function endPoll(client, poll) {
  if (!closePoll(poll.id)) return; // أُغلق بالفعل من مكان ثاني

  const channel = await client.channels.fetch(poll.channel_id).catch(() => null);
  if (!channel) return;

  const results = getPollResults(poll.id, poll.options.length);
  const embed = buildPollEmbed(poll, results, true);

  if (poll.message_id) {
    const msg = await channel.messages.fetch(poll.message_id).catch(() => null);
    if (msg) await msg.edit({ embeds: [embed], components: [buildPollButtons(poll.id, poll.options.length, true)] }).catch(() => {});
  }
}

async function checkDuePolls(client) {
  const due = getDuePolls();
  for (const poll of due) {
    await endPoll(client, poll).catch(err => console.error('[Poll] فشل الإغلاق التلقائي:', err));
  }
}

module.exports = { buildPollButtons, buildPollEmbed, handlePollVote, endPoll, checkDuePolls };
