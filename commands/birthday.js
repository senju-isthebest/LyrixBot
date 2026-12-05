const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { setBirthday, removeBirthday, getBirthday, getUpcomingBirthdays } = require('../utils/database');
const { COLOR_SUCCESS, COLOR_PRIMARY } = require('../utils/config');

const MONTH_NAMES = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];

module.exports = {
  data: new SlashCommandBuilder()
    .setName('birthday')
    .setDescription('🎂 عيد ميلادك')
    .addSubcommand(sc =>
      sc.setName('set').setDescription('سجّل تاريخ ميلادك')
        .addIntegerOption(o => o.setName('month').setDescription('الشهر (1-12)').setMinValue(1).setMaxValue(12).setRequired(true))
        .addIntegerOption(o => o.setName('day').setDescription('اليوم (1-31)').setMinValue(1).setMaxValue(31).setRequired(true))
        .addIntegerOption(o => o.setName('year').setDescription('السنة (اختياري)').setMinValue(1900).setMaxValue(2020).setRequired(false)),
    )
    .addSubcommand(sc => sc.setName('remove').setDescription('احذف تاريخ ميلادك المسجّل'))
    .addSubcommand(sc => sc.setName('upcoming').setDescription('أعياد الميلاد القادمة بالسيرفر')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'set') {
      const month = interaction.options.getInteger('month');
      const day = interaction.options.getInteger('day');
      const year = interaction.options.getInteger('year');

      // فحص بسيط لصحة التاريخ (مثال: 31 فبراير غير صحيح)
      const daysInMonth = new Date(2024, month, 0).getDate(); // 2024 سنة كبيسة، أوسع فحص ممكن
      if (day > daysInMonth) {
        return interaction.reply({ content: `❌ الشهر ${month} ما فيه ${day} يوم.`, ephemeral: true });
      }

      setBirthday(interaction.user.id, interaction.guildId, month, day, year);
      const embed = new EmbedBuilder()
        .setColor(COLOR_SUCCESS)
        .setDescription(`✅ تم تسجيل عيد ميلادك: **${day} ${MONTH_NAMES[month - 1]}**${year ? ` ${year}` : ''}`);
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'remove') {
      const removed = removeBirthday(interaction.user.id, interaction.guildId);
      return interaction.reply({ content: removed ? '✅ تم حذف تاريخ ميلادك.' : 'ℹ️ ما عندك تاريخ ميلاد مسجّل.', ephemeral: true });
    }

    if (sub === 'upcoming') {
      const rows = getUpcomingBirthdays(interaction.guildId, 15);
      if (rows.length === 0) return interaction.reply({ content: 'ℹ️ ما فيه أعياد ميلاد مسجّلة بعد.', ephemeral: true });

      const embed = new EmbedBuilder()
        .setTitle('🎂 أعياد الميلاد المسجّلة')
        .setColor(COLOR_PRIMARY)
        .setDescription(rows.map(b => `<@${b.user_id}> — ${b.day} ${MONTH_NAMES[b.month - 1]}`).join('\n'))
        .setFooter({ text: `${rows.length} عضو` });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },
};
