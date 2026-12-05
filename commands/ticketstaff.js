const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const {
  addTicketStaffMember, removeTicketStaffMember, getTicketStaffMembers,
} = require('../utils/database');
const { COLOR_PRIMARY, COLOR_SUCCESS } = require('../utils/config');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ticketstaff')
    .setDescription('🎫 إدارة أعضاء طاقم التذاكر (وصول فردي بدون الحاجة لرتبة)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sc => sc
      .setName('add')
      .setDescription('إضافة عضو لطاقم التذاكر')
      .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('remove')
      .setDescription('إزالة عضو من طاقم التذاكر')
      .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('list')
      .setDescription('عرض طاقم التذاكر الحالي')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'add') {
      const target = interaction.options.getUser('member');
      addTicketStaffMember(interaction.guild.id, target.id, interaction.user.id);
      return interaction.reply({ content: `✅ تمت إضافة ${target} لطاقم التذاكر — راح يشوف كل التذاكر الجديدة (والحالية غير المستلمة).` });
    }

    if (sub === 'remove') {
      const target = interaction.options.getUser('member');
      const removed = removeTicketStaffMember(interaction.guild.id, target.id);
      return interaction.reply({
        content: removed ? `✅ تمت إزالة ${target} من طاقم التذاكر.` : `⚠️ ${target} غير مضاف أصلاً لطاقم التذاكر.`,
      });
    }

    if (sub === 'list') {
      const staff = getTicketStaffMembers(interaction.guild.id);
      if (staff.length === 0) return interaction.reply({ content: '📭 لا يوجد أعضاء طاقم تذاكر إضافيون حالياً (بخلاف الرتبة الأساسية).', ephemeral: true });

      const embed = new EmbedBuilder()
        .setTitle('🎫 طاقم التذاكر الإضافي')
        .setDescription(staff.map(s => `<@${s.user_id}>`).join('\n'));
      applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_PRIMARY, footer: `الإجمالي: ${staff.length}` });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },
};
