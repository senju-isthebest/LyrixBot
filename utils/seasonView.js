const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getSeasonArchive, getSeasonArchiveCount } = require('../utils/database');
const { COLOR_PURPLE } = require('../utils/config');
const { applyGuildBranding } = require('../utils/guildBranding');

const PAGE_SIZE = 10;
const MEDALS = ['🥇', '🥈', '🥉'];

async function buildSeasonPage(season, page = 0) {
  const total = getSeasonArchiveCount(season.id);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  page = Math.min(Math.max(0, page), totalPages - 1);

  const rows = getSeasonArchive(season.id, PAGE_SIZE, page * PAGE_SIZE);

  const description = rows.length === 0
    ? 'لا يوجد بيانات مؤرشفة لهذا الموسم.'
    : rows.map(r => {
        const medal = MEDALS[r.rank - 1] ?? `**${r.rank}.**`;
        return `${medal} <@${r.user_id}> — **${r.points.toLocaleString()}** نقطة`;
      }).join('\n');

  const embed = new EmbedBuilder()
    .setColor(COLOR_PURPLE)
    .setTitle(`🏆 أرشيف الموسم: ${season.name}`)
    .setDescription(description)
    .setFooter({ text: `صفحة ${page + 1}/${totalPages}` })
    .setTimestamp();

  applyGuildBranding(embed, season.guild_id, { fallbackColor: COLOR_PURPLE });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`season_page_${season.id}_${page - 1}`).setLabel('◀ السابق').setStyle(ButtonStyle.Secondary).setDisabled(page <= 0),
    new ButtonBuilder().setCustomId(`season_page_${season.id}_${page + 1}`).setLabel('التالي ▶').setStyle(ButtonStyle.Secondary).setDisabled(page >= totalPages - 1),
  );

  return { embeds: [embed], components: [row] };
}

module.exports = { buildSeasonPage, PAGE_SIZE };
