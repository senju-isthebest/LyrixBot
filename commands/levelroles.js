const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { addLevelRole, removeLevelRole, getLevelRoles } = require('../utils/database');
const { COLOR_SUCCESS, COLOR_PRIMARY } = require('../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('levelroles')
    .setDescription('🏆 إدارة رتب المكافآت التلقائية عند بلوغ نقاط معيّنة')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sc =>
      sc.setName('add').setDescription('أضف رتبة مكافأة عند نقاط معيّنة')
        .addIntegerOption(o => o.setName('points').setDescription('النقاط المطلوبة').setMinValue(1).setRequired(true))
        .addRoleOption(o => o.setName('role').setDescription('الرتبة').setRequired(true)),
    )
    .addSubcommand(sc =>
      sc.setName('remove').setDescription('احذف رتبة مكافأة')
        .addRoleOption(o => o.setName('role').setDescription('الرتبة').setRequired(true)),
    )
    .addSubcommand(sc => sc.setName('list').setDescription('عرض كل رتب المكافآت المضبوطة')),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    const sub = interaction.options.getSubcommand();

    if (sub === 'add') {
      const points = interaction.options.getInteger('points');
      const role = interaction.options.getRole('role');
      addLevelRole(interaction.guildId, points, role.id);
      const embed = new EmbedBuilder()
        .setColor(COLOR_SUCCESS)
        .setDescription(`✅ أي عضو يوصل لـ **${points}** نقطة بيحصل تلقائياً على رتبة ${role}`);
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'remove') {
      const role = interaction.options.getRole('role');
      const removed = removeLevelRole(interaction.guildId, role.id);
      return interaction.reply({
        content: removed ? t('levelroles.removed', { role }) : t('levelroles.notConfigured'),
        ephemeral: true,
      });
    }

    if (sub === 'list') {
      const rows = getLevelRoles(interaction.guildId);
      if (rows.length === 0) return interaction.reply({ content: t('levelroles.none'), ephemeral: true });

      const embed = new EmbedBuilder()
        .setTitle(t('levelroles.title'))
        .setColor(COLOR_PRIMARY)
        .setDescription(rows.map(r => `**${r.points_required}** نقطة → <@&${r.role_id}>`).join('\n'))
        .setFooter({ text: t('levelroles.footer', { count: rows.length }) });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },
};
