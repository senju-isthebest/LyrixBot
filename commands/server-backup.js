const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { createSnapshot, restoreSnapshot } = require('../utils/serverBackup');
const { getGuildBackups, deleteServerBackup } = require('../utils/database');
const { COLOR_PRIMARY, COLOR_SUCCESS } = require('../utils/config');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('server-backup')
    .setDescription('💾 نسخ احتياطي لبنية السيرفر (رتب وقنوات) — للطوارئ بعد حادث تخريب')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sc => sc
      .setName('create')
      .setDescription('أخذ لقطة حالية من رتب وقنوات السيرفر')
      .addStringOption(o => o.setName('label').setDescription('تسمية (اختياري)').setRequired(false)))
    .addSubcommand(sc => sc
      .setName('list')
      .setDescription('عرض النسخ الاحتياطية المتاحة'))
    .addSubcommand(sc => sc
      .setName('restore')
      .setDescription('استرجاع الرتب/القنوات المفقودة من نسخة احتياطية')
      .addIntegerOption(o => o.setName('id').setDescription('رقم النسخة الاحتياطية (من /server-backup list)').setRequired(true))
      .addBooleanOption(o => o.setName('roles').setDescription('استرجاع الرتب المفقودة؟ (افتراضي: نعم)').setRequired(false))
      .addBooleanOption(o => o.setName('channels').setDescription('استرجاع القنوات المفقودة؟ (افتراضي: لا)').setRequired(false)))
    .addSubcommand(sc => sc
      .setName('delete')
      .setDescription('حذف نسخة احتياطية')
      .addIntegerOption(o => o.setName('id').setDescription('رقم النسخة الاحتياطية').setRequired(true))),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'create') {
      await interaction.deferReply();
      const label = interaction.options.getString('label');
      const id = await createSnapshot(interaction.guild, label, interaction.user.id);
      return interaction.editReply({ content: `💾 تم أخذ نسخة احتياطية رقم **#${id}** — تشمل ${interaction.guild.roles.cache.size - 1} رتبة و ${interaction.guild.channels.cache.size} قناة.` });
    }

    if (sub === 'list') {
      const backups = getGuildBackups(interaction.guild.id);
      if (backups.length === 0) return interaction.reply({ content: '📭 ما فيه نسخ احتياطية بعد. استخدم `/server-backup create`.', ephemeral: true });

      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle('💾 النسخ الاحتياطية المتاحة')
        .setDescription(backups.map(b => `**#${b.id}** ${b.label ? `— ${b.label}` : ''} — <t:${Math.floor(new Date(b.created_at).getTime() / 1000)}:R>`).join('\n'));
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'restore') {
      const id = interaction.options.getInteger('id');
      const restoreRoles = interaction.options.getBoolean('roles') ?? true;
      const restoreChannels = interaction.options.getBoolean('channels') ?? false;

      await interaction.deferReply();
      try {
        const report = await restoreSnapshot(interaction.guild, id, { restoreRoles, restoreChannels });
        const embed = new EmbedBuilder()
          .setColor(COLOR_SUCCESS)
          .setTitle('✅ تم الاسترجاع')
          .addFields(
            { name: 'رتب مُرجعة', value: `${report.rolesRestored}`, inline: true },
            { name: 'قنوات مُرجعة', value: `${report.channelsRestored}`, inline: true },
          );
        if (report.errors.length > 0) embed.addFields({ name: '⚠️ أخطاء', value: report.errors.slice(0, 10).join('\n').slice(0, 1000) });
        applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_SUCCESS });
        await interaction.editReply({ embeds: [embed] });
      } catch (err) {
        await interaction.editReply({ content: `❌ ${err.message}` });
      }
      return;
    }

    if (sub === 'delete') {
      const id = interaction.options.getInteger('id');
      const removed = deleteServerBackup(id, interaction.guild.id);
      return interaction.reply({
        content: removed ? `🗑️ تم حذف النسخة الاحتياطية #${id}.` : '❌ ما لقيت نسخة بهذا الرقم.',
        ephemeral: true,
      });
    }
  },
};
