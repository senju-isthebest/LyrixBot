const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { checkAllowedAdmin } = require('../utils/checkAdminUser');
const {
  endSeasonAndArchive, listSeasons, getSeasonByName, getActiveSeason,
} = require('../utils/database');
const { buildSeasonPage } = require('../utils/seasonView');
const { COLOR_PRIMARY, COLOR_GOLD } = require('../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('season')
    .setDescription('🏆 إدارة المواسم (Seasonal Leaderboards)')
    .addSubcommand(sc => sc.setName('end').setDescription('ينهي الموسم الحالي: يؤرشف اللوحة ويصفّر نقاط الجميع'))
    .addSubcommand(sc => sc.setName('list').setDescription('عرض كل المواسم السابقة'))
    .addSubcommand(sc =>
      sc.setName('leaderboard').setDescription('عرض لوحة موسم مؤرشف')
        .addStringOption(o => o.setName('name').setDescription('اسم الموسم (اتركه فارغاً لآخر موسم مؤرشف)').setRequired(false)),
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'end') {
      if (!await checkAllowedAdmin(interaction)) return;

      await interaction.deferReply({ ephemeral: true });
      const result = endSeasonAndArchive(interaction.guildId, interaction.user.id);

      const embed = new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle('🏆 انتهى الموسم!')
        .setDescription(`تم أرشفة **${result.archivedCount}** عضو وتصفير نقاط الجميع.\nبدأ موسم جديد تلقائياً.`)
        .setFooter({ text: `استخدم /season leaderboard لعرض أرشيف الموسم المنتهي` });

      return interaction.editReply({ embeds: [embed] });
    }

    if (sub === 'list') {
      const seasons = listSeasons(interaction.guildId);
      if (seasons.length === 0) {
        return interaction.reply({ content: 'ℹ️ لا يوجد أي مواسم مسجّلة بعد.', ephemeral: true });
      }
      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle('📅 قائمة المواسم')
        .setDescription(seasons.map(s =>
          `**${s.name}** — ${s.status === 'active' ? '🟢 نشط حالياً' : `🔒 انتهى ${s.ended_at ? `<t:${Math.floor(new Date(s.ended_at).getTime() / 1000)}:R>` : ''}`}`
        ).join('\n'));
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'leaderboard') {
      const name = interaction.options.getString('name');
      let season;
      if (name) {
        season = getSeasonByName(interaction.guildId, name);
      } else {
        season = listSeasons(interaction.guildId).find(s => s.status === 'archived');
      }

      if (!season) {
        return interaction.reply({ content: '❌ ما لقيت موسم مؤرشف بهذا الاسم. استخدم `/season list` لعرض الأسماء المتاحة.', ephemeral: true });
      }

      await interaction.deferReply();
      const payload = await buildSeasonPage(season, 0);
      return interaction.editReply(payload);
    }
  },
};
