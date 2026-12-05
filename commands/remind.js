const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { addReminder, getUserReminders, cancelReminder } = require('../utils/database');
const { parseDurationToMs } = require('../utils/timeParser');
const { COLOR_PRIMARY } = require('../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('remind')
    .setDescription('⏰ خلّي البوت يذكّرك بشي بعد مدة معيّنة')
    .addSubcommand(sc => sc
      .setName('me')
      .setDescription('إنشاء تذكير جديد')
      .addStringOption(o => o.setName('duration').setDescription('بعد كم — مثال: 10m, 2h, 1d').setRequired(true))
      .addStringOption(o => o.setName('message').setDescription('التذكير').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('list')
      .setDescription('عرض تذكيراتك النشطة'))
    .addSubcommand(sc => sc
      .setName('cancel')
      .setDescription('إلغاء تذكير')
      .addIntegerOption(o => o.setName('id').setDescription('رقم التذكير (من /remind list)').setRequired(true))),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'me') {
      const durationInput = interaction.options.getString('duration');
      const message = interaction.options.getString('message').slice(0, 500);
      const durationMs = parseDurationToMs(durationInput);

      if (!durationMs) return interaction.reply({ content: '❌ صيغة المدة غير صحيحة. أمثلة: 10m, 2h, 1d', ephemeral: true });
      if (durationMs > 30 * 86_400_000) return interaction.reply({ content: '❌ أقصى مدة للتذكير 30 يوم.', ephemeral: true });

      const remindAt = new Date(Date.now() + durationMs).toISOString();
      const id = addReminder(interaction.guild.id, interaction.user.id, interaction.channel.id, message, remindAt);

      return interaction.reply({
        content: `⏰ تمام! راح أذكّرك بعد **${durationInput}** (تذكير #${id})\n📝 "${message}"`,
        ephemeral: true,
      });
    }

    if (sub === 'list') {
      const reminders = getUserReminders(interaction.guild.id, interaction.user.id);
      if (reminders.length === 0) return interaction.reply({ content: '📭 ما عندك تذكيرات نشطة.', ephemeral: true });

      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle('⏰ تذكيراتك النشطة')
        .setDescription(reminders.map(r => `**#${r.id}** — <t:${Math.floor(new Date(r.remind_at).getTime() / 1000)}:R>\n📝 ${r.message}`).join('\n\n'));
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'cancel') {
      const id = interaction.options.getInteger('id');
      const cancelled = cancelReminder(id, interaction.user.id);
      return interaction.reply({
        content: cancelled ? `✅ تم إلغاء التذكير #${id}.` : '❌ ما لقيت تذكير بهذا الرقم يخصك.',
        ephemeral: true,
      });
    }
  },
};
