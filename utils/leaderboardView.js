const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getLeaderboard, getLeaderboardCount } = require('../utils/database');
const { COLOR_GOLD } = require('../utils/config');
const { applyGuildBranding } = require('../utils/guildBranding');

const PAGE_SIZE = 10;
const MEDALS = ['🥇', '🥈', '🥉'];

async function buildLeaderboardPage(guild, page = 0) {
  const total = getLeaderboardCount(guild.id);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  page = Math.min(Math.max(0, page), totalPages - 1);

  const rows = getLeaderboard(guild.id, PAGE_SIZE, page * PAGE_SIZE);

  let description;
  if (rows.length === 0) {
    description = 'لا يوجد بيانات بعد.';
  } else {
    const lines = rows.map((row, i) => {
      const rank = page * PAGE_SIZE + i;
      const medal = MEDALS[rank] ?? `**${rank + 1}.**`;
      return `${medal} <@${row.user_id}> — **${row.points.toLocaleString()}** نقطة`;
    });
    description = lines.join('\n');
  }

  const embed = new EmbedBuilder()
    .setTitle('🏆 لوحة المتصدرين')
    .setDescription(description)
    .setTimestamp();
  applyGuildBranding(embed, guild.id, { fallbackColor: COLOR_GOLD, footer: `صفحة ${page + 1}/${totalPages} — كل 300 رسالة أو 10 ساعات فويس = نقطة` });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`lb_page_${page - 1}`).setLabel('◀ السابق').setStyle(ButtonStyle.Secondary).setDisabled(page <= 0),
    new ButtonBuilder().setCustomId(`lb_page_${page + 1}`).setLabel('التالي ▶').setStyle(ButtonStyle.Secondary).setDisabled(page >= totalPages - 1),
  );

  return { embeds: [embed], components: [row] };
}

module.exports = { buildLeaderboardPage, PAGE_SIZE };
