const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { botT } = require('./botI18n');
const {
  getGiveaway, enterGiveaway, getGiveawayEntryCount, getGiveawayEntrants,
  markGiveawayEnded, getDueGiveaways, drawGiveaway, getUser,
} = require('./database');
const { COLOR_GOLD, COLOR_ERROR } = require('./config');
const { applyGuildBranding } = require('./guildBranding');
const { sendIfEnabled } = require('./dmSettings');
const { fireTrigger: fireAutomation } = require('./automationEngine');

function buildGiveawayButton(giveawayId, disabled = false, ctx = 'ar') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`giveaway_enter_${giveawayId}`).setLabel(botT(ctx, 'gw.btnEnter')).setStyle(ButtonStyle.Success).setDisabled(disabled),
  );
}

function buildGiveawayEmbed(giveaway, entryCount, ended = false, winners = null) {
  const endsTs = Math.floor(giveaway.ends_at / 1000);
  const embed = new EmbedBuilder()
    .setTitle(`🎉 ${giveaway.prize}`)
    .addFields(
      { name: botT(giveaway.guild_id, 'gw.fWinners'), value: `${giveaway.winner_count}`, inline: true },
      { name: botT(giveaway.guild_id, 'gw.fEntrants'), value: `${entryCount}`, inline: true },
      { name: botT(giveaway.guild_id, ended ? 'gw.fEnded' : 'gw.fEnds'), value: `<t:${endsTs}:R>`, inline: true },
      { name: botT(giveaway.guild_id, 'gw.fHost'), value: `<@${giveaway.host_id}>`, inline: true },
    )
    .setTimestamp();
  const reqs = [];
  if (giveaway.req_role_id) reqs.push(botT(giveaway.guild_id, 'gw.reqRole', { role: `<@&${giveaway.req_role_id}>` }));
  if (giveaway.min_points) reqs.push(botT(giveaway.guild_id, 'gw.reqPoints', { n: giveaway.min_points }));
  if (reqs.length) embed.addFields({ name: botT(giveaway.guild_id, 'gw.fRequirements'), value: reqs.join(' • '), inline: false });
  applyGuildBranding(embed, giveaway.guild_id, { fallbackColor: ended ? COLOR_ERROR : COLOR_GOLD, footer: botT(giveaway.guild_id, 'gw.footer', { id: giveaway.id }) });

  if (ended) {
    embed.setDescription(
      winners && winners.length > 0
        ? botT(giveaway.guild_id, 'gw.winnersLine', { users: winners.map(w => `<@${w}>`).join(', ') })
        : botT(giveaway.guild_id, 'gw.noEntrants')
    );
  } else {
    embed.setDescription(botT(giveaway.guild_id, 'gw.pressToEnter'));
  }

  return embed;
}

async function handleGiveawayEntry(interaction) {
  const giveawayId = parseInt(interaction.customId.replace('giveaway_enter_', ''), 10);
  const giveaway = getGiveaway(giveawayId);
  if (!giveaway || giveaway.guild_id !== interaction.guild.id || giveaway.status !== 'active') {
    return interaction.reply({ content: botT(interaction, 'gw.notAvailable'), ephemeral: true });
  }

  const unmet = checkGiveawayRequirements(giveaway, interaction.member);
  if (unmet) return interaction.reply({ content: unmet, ephemeral: true });

  const entered = enterGiveaway(giveawayId, interaction.user.id);
  if (!entered) {
    return interaction.reply({ content: botT(interaction, 'gw.alreadyIn'), ephemeral: true });
  }

  const entryCount = getGiveawayEntryCount(giveawayId);
  await interaction.reply({ content: botT(interaction, 'gw.entered', { count: entryCount }), ephemeral: true });

  if (giveaway.message_id) {
    const msg = await interaction.channel.messages.fetch(giveaway.message_id).catch(() => null);
    if (msg) {
      const embed = buildGiveawayEmbed(giveaway, entryCount);
      await msg.edit({ embeds: [embed] }).catch(() => {});
    }
  }
}

function checkGiveawayRequirements(giveaway, member) {
  if (giveaway.req_role_id && !member?.roles?.cache?.has(giveaway.req_role_id)) {
    return botT(giveaway.guild_id, 'gw.needRole', { role: `<@&${giveaway.req_role_id}>` });
  }
  if (giveaway.min_points != null && giveaway.min_points > 0) {
    const pts = getUser(member?.id, giveaway.guild_id)?.points || 0;
    if (pts < giveaway.min_points) return botT(giveaway.guild_id, 'gw.needPoints', { min: giveaway.min_points, have: pts });
  }
  return null;
}

function pickWinners(entrants, count) {
  const pool = [...entrants];
  const winners = [];
  while (winners.length < count && pool.length > 0) {
    const idx = Math.floor(Math.random() * pool.length);
    winners.push(pool.splice(idx, 1)[0]);
  }
  return winners;
}

async function endGiveaway(client, giveaway, isReroll = false, drawnBy = null) {
  if (!isReroll && !markGiveawayEnded(giveaway.id)) return; // انتهت بالفعل من مكان ثاني

  const draw = drawGiveaway(giveaway.id, giveaway.guild_id, giveaway.winner_count, drawnBy, pickWinners, isReroll);
  if (!draw) return null;
  const winners = draw.winners;
  const entrants = { length: draw.entrantCount };

  const channel = await client.channels.fetch(giveaway.channel_id).catch(() => null);
  if (!channel) return winners; // السحب سُجّل؛ القناة محذوفة فلا إعلان

  const embed = buildGiveawayEmbed(giveaway, entrants.length, true, winners);

  if (giveaway.message_id) {
    const msg = await channel.messages.fetch(giveaway.message_id).catch(() => null);
    if (msg) await msg.edit({ embeds: [embed], components: [buildGiveawayButton(giveaway.id, true, giveaway.guild_id)] }).catch(() => {});
  }

  const announceContent = winners.length > 0
    ? botT(giveaway.guild_id, 'gw.announceWin', { users: winners.map(w => `<@${w}>`).join(', '), prize: giveaway.prize })
    : botT(giveaway.guild_id, 'gw.announceNone', { prize: giveaway.prize });
  await channel.send({ content: announceContent }).catch(() => {});

  const guildForAuto = client.guilds.cache.get(giveaway.guild_id);
  for (const winnerId of winners) {
    if (guildForAuto) guildForAuto.members.fetch(winnerId).then(m => fireAutomation(guildForAuto, m, 'giveaway_ended', {})).catch(() => {});
    const user = await client.users.fetch(winnerId).catch(() => null);
    if (user) {
      await sendIfEnabled(user, giveaway.guild_id, {
        embeds: [applyGuildBranding(new EmbedBuilder().setTitle(botT({ guildId: giveaway.guild_id, user }, 'gw.dmTitle')).setDescription(botT({ guildId: giveaway.guild_id, user }, 'gw.dmBody', { prize: giveaway.prize })), giveaway.guild_id, { fallbackColor: COLOR_GOLD })],
      });
    }
  }

  return winners;
}

async function checkDueGiveaways(client) {
  const due = getDueGiveaways();
  for (const giveaway of due) {
    await endGiveaway(client, giveaway).catch(err => console.error('[Giveaway] فشل الإنهاء التلقائي:', err));
  }
}

module.exports = {
  buildGiveawayButton, buildGiveawayEmbed, handleGiveawayEntry, endGiveaway, checkDueGiveaways, pickWinners, checkGiveawayRequirements,
};
