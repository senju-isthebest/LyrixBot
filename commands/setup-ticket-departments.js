const {
  SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder,
} = require('discord.js');
const { addTicketDepartment, getGuildTicketDepartments, removeTicketDepartment } = require('../utils/database');
const { COLOR_PRIMARY } = require('../utils/config');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setup-ticket-departments')
    .setDescription('🗂️ إدارة أقسام التذاكر (دعم/بلاغات/شراكات...)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sc => sc
      .setName('add')
      .setDescription('إضافة قسم جديد')
      .addStringOption(o => o.setName('name').setDescription('اسم القسم').setRequired(true))
      .addChannelOption(o => o.setName('category').setDescription('الفئة اللي تُنشأ تحتها تذاكر هذا القسم').setRequired(true))
      .addRoleOption(o => o.setName('staff_role').setDescription('رتبة موظفي هذا القسم').setRequired(true))
      .addStringOption(o => o.setName('emoji').setDescription('إيموجي (اختياري)').setRequired(false)))
    .addSubcommand(sc => sc
      .setName('remove')
      .setDescription('حذف قسم')
      .addIntegerOption(o => o.setName('id').setDescription('رقم القسم').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('post')
      .setDescription('نشر لوحة اختيار الأقسام بهذي القناة')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'add') {
      const name = interaction.options.getString('name');
      const category = interaction.options.getChannel('category');
      const staffRole = interaction.options.getRole('staff_role');
      const emoji = interaction.options.getString('emoji');

      const id = addTicketDepartment(interaction.guild.id, name, emoji, category.id, staffRole.id);
      return interaction.reply({ content: `✅ تم إضافة قسم "${name}" برقم #${id}.`, ephemeral: true });
    }

    if (sub === 'remove') {
      const id = interaction.options.getInteger('id');
      const removed = removeTicketDepartment(id, interaction.guild.id);
      return interaction.reply({ content: removed ? `✅ تم حذف القسم #${id}.` : '❌ ما لقيت هذا القسم.', ephemeral: true });
    }

    if (sub === 'post') {
      const departments = getGuildTicketDepartments(interaction.guild.id);
      if (departments.length === 0) {
        return interaction.reply({ content: '❌ ما فيه أقسام مضافة بعد — استخدم `/setup-ticket-departments add` أولاً.', ephemeral: true });
      }

      const embed = new EmbedBuilder()
        .setTitle('🎫 افتح تذكرة')
        .setDescription('اختر القسم المناسب من القائمة بالأسفل:');
      applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_PRIMARY });

      const menu = new StringSelectMenuBuilder()
        .setCustomId('ticket_department_select')
        .setPlaceholder('اختر قسم...')
        .addOptions(departments.map(d => ({
          label: d.name,
          value: `${d.id}`,
          emoji: d.emoji || undefined,
        })));

      await interaction.channel.send({ embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] });
      return interaction.reply({ content: '✅ تم نشر لوحة الأقسام.', ephemeral: true });
    }
  },
};
