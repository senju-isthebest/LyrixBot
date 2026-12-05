const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { parseDurationToMs } = require('../utils/timeParser');
const { addTempRole, getActiveTempRoles, revokeTempRole } = require('../utils/database');
const { COLOR_SUCCESS, COLOR_PRIMARY } = require('../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('temprole')
    .setDescription('⏱️ إدارة الرتب المؤقتة')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand(sc =>
      sc.setName('add').setDescription('امنح رتبة مؤقتة لعضو')
        .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
        .addRoleOption(o => o.setName('role').setDescription('الرتبة').setRequired(true))
        .addStringOption(o => o.setName('duration').setDescription('المدة (مثال: 1h, 7d)').setRequired(true)),
    )
    .addSubcommand(sc =>
      sc.setName('remove').setDescription('اسحب رتبة مؤقتة قبل انتهائها')
        .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
        .addRoleOption(o => o.setName('role').setDescription('الرتبة').setRequired(true)),
    )
    .addSubcommand(sc => sc.setName('list').setDescription('عرض كل الرتب المؤقتة النشطة')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'add') {
      const member = interaction.options.getMember('member');
      const role = interaction.options.getRole('role');
      const durationStr = interaction.options.getString('duration');

      if (!member) return interaction.reply({ content: '❌ ما قدرت ألقى هذا العضو بالسيرفر.', ephemeral: true });

      const ms = parseDurationToMs(durationStr);
      if (!ms) return interaction.reply({ content: '❌ صيغة المدة غير صحيحة. أمثلة: `1h`, `7d`', ephemeral: true });

      await interaction.deferReply({ ephemeral: true });

      try {
        await member.roles.add(role, `رتبة مؤقتة بواسطة ${interaction.user.tag}`);
      } catch (err) {
        return interaction.editReply({ content: '❌ ما قدرت أمنح الرتبة — تأكد إن رتبة البوت أعلى من هذي الرتبة.' });
      }

      const expiresAt = Date.now() + ms;
      addTempRole(interaction.guildId, member.id, role.id, expiresAt, interaction.user.id);

      const embed = new EmbedBuilder()
        .setColor(COLOR_SUCCESS)
        .setDescription(`✅ تم منح ${member} رتبة ${role} حتى <t:${Math.floor(expiresAt / 1000)}:R>`);
      return interaction.editReply({ embeds: [embed] });
    }

    if (sub === 'remove') {
      const member = interaction.options.getMember('member');
      const role = interaction.options.getRole('role');
      if (!member) return interaction.reply({ content: '❌ ما قدرت ألقى هذا العضو بالسيرفر.', ephemeral: true });

      await interaction.deferReply({ ephemeral: true });
      revokeTempRole(interaction.guildId, member.id, role.id);
      await member.roles.remove(role, `سحب رتبة مؤقتة بواسطة ${interaction.user.tag}`).catch(() => {});
      return interaction.editReply({ content: `✅ تم سحب رتبة ${role} من ${member}.` });
    }

    if (sub === 'list') {
      const rows = getActiveTempRoles(interaction.guildId);
      if (rows.length === 0) return interaction.reply({ content: 'ℹ️ لا يوجد رتب مؤقتة نشطة حالياً.', ephemeral: true });

      const embed = new EmbedBuilder()
        .setTitle('⏱️ الرتب المؤقتة النشطة')
        .setColor(COLOR_PRIMARY)
        .setDescription(rows.map(r => `<@${r.user_id}> — <@&${r.role_id}> — تنتهي <t:${Math.floor(r.expires_at / 1000)}:R>`).join('\n'))
        .setFooter({ text: `${rows.length} رتبة مؤقتة` });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },
};
