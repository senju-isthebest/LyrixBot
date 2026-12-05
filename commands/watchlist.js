const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { addToWatchlist, removeFromWatchlist, getWatchlist } = require('../utils/database');
const { isModerator } = require('../utils/moderation');
const { COLOR_ORANGE } = require('../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('watchlist')
    .setDescription('👁️ قائمة مراقبة الأعضاء المشتبه بهم')
    .addSubcommand(sc => sc
      .setName('add')
      .setDescription('إضافة عضو لقائمة المراقبة')
      .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('السبب').setRequired(false)))
    .addSubcommand(sc => sc
      .setName('remove')
      .setDescription('إزالة عضو من قائمة المراقبة')
      .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('list')
      .setDescription('عرض كل الأعضاء المراقَبين')),

  async execute(interaction) {
    if (!isModerator(interaction.member)) {
      return interaction.reply({ content: '❌ ما عندك صلاحية.', ephemeral: true });
    }

    const sub = interaction.options.getSubcommand();

    if (sub === 'add') {
      const target = interaction.options.getUser('member');
      const reason = interaction.options.getString('reason') || 'غير محدد';
      addToWatchlist(interaction.guild.id, target.id, reason, interaction.user.id);
      return interaction.reply({ content: `👁️ تمت إضافة ${target} لقائمة المراقبة.\n**السبب:** ${reason}`, ephemeral: true });
    }

    if (sub === 'remove') {
      const target = interaction.options.getUser('member');
      const removed = removeFromWatchlist(interaction.guild.id, target.id);
      return interaction.reply({ content: removed ? `✅ تمت إزالة ${target} من قائمة المراقبة.` : `⚠️ ${target} غير موجود بالقائمة.`, ephemeral: true });
    }

    if (sub === 'list') {
      const watchlist = getWatchlist(interaction.guild.id);
      if (watchlist.length === 0) return interaction.reply({ content: '📭 قائمة المراقبة فاضية.', ephemeral: true });

      const embed = new EmbedBuilder()
        .setColor(COLOR_ORANGE)
        .setTitle('👁️ قائمة المراقبة')
        .setDescription(watchlist.map(w => `<@${w.user_id}> — ${w.reason || 'بدون سبب'}`).join('\n'))
        .setFooter({ text: `الإجمالي: ${watchlist.length}` });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },
};
