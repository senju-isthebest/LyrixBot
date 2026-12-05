const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { checkAllowedAdmin } = require('../utils/checkAdminUser');
const {
  addReactionRole, removeReactionRole, getAllReactionRoles, getReactionRolesForMessage,
} = require('../utils/database');
const { COLOR_PRIMARY, COLOR_SUCCESS, COLOR_ERROR } = require('../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('reaction-roles')
    .setDescription('🎭 إدارة الرتب التفاعلية (Reaction Roles)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sc =>
      sc.setName('add').setDescription('ربط رياكشن برتبة على رسالة معيّنة')
        .addStringOption(o => o.setName('message_id').setDescription('معرف الرسالة (Message ID)').setRequired(true))
        .addStringOption(o => o.setName('emoji').setDescription('الإيموجي (يوني كود أو إيموجي مخصص)').setRequired(true))
        .addRoleOption(o => o.setName('role').setDescription('الرتبة اللي تُمنح').setRequired(true))
        .addChannelOption(o => o.setName('channel').setDescription('القناة اللي فيها الرسالة (اختياري لو نفس القناة الحالية)').setRequired(false)),
    )
    .addSubcommand(sc =>
      sc.setName('remove').setDescription('إزالة ربط رياكشن من رسالة')
        .addStringOption(o => o.setName('message_id').setDescription('معرف الرسالة').setRequired(true))
        .addStringOption(o => o.setName('emoji').setDescription('الإيموجي').setRequired(true)),
    )
    .addSubcommand(sc => sc.setName('list').setDescription('عرض كل الرتب التفاعلية المفعّلة بالسيرفر')),

  async execute(interaction) {
    if (!await checkAllowedAdmin(interaction)) return;

    const sub = interaction.options.getSubcommand();

    if (sub === 'add') {
      const messageId = interaction.options.getString('message_id').trim();
      const emoji = interaction.options.getString('emoji').trim();
      const role = interaction.options.getRole('role');
      const channel = interaction.options.getChannel('channel') || interaction.channel;

      await interaction.deferReply({ ephemeral: true });

      const targetMessage = await channel.messages.fetch(messageId).catch(() => null);
      if (!targetMessage) {
        return interaction.editReply({ content: `❌ ما لقيت رسالة بهذا المعرف في ${channel}.` });
      }

      try {
        await targetMessage.react(emoji);
      } catch (err) {
        return interaction.editReply({ content: `❌ ما قدرت أضيف هذا الإيموجي (${emoji}) — تأكد إنه صحيح ومتاح للبوت.` });
      }

      addReactionRole(interaction.guildId, channel.id, messageId, emoji, role.id);

      const embed = new EmbedBuilder()
        .setColor(COLOR_SUCCESS)
        .setDescription(`✅ تم ربط ${emoji} برتبة ${role} على [هذي الرسالة](${targetMessage.url})`);
      return interaction.editReply({ embeds: [embed] });
    }

    if (sub === 'remove') {
      const messageId = interaction.options.getString('message_id').trim();
      const emoji = interaction.options.getString('emoji').trim();
      const removed = removeReactionRole(messageId, emoji, interaction.guildId);
      return interaction.reply({
        content: removed ? `✅ تم إزالة الربط بنجاح.` : `ℹ️ ما لقيت ربط بهذا الإيموجي على هذي الرسالة.`,
        ephemeral: true,
      });
    }

    if (sub === 'list') {
      const rows = getAllReactionRoles(interaction.guildId);
      if (rows.length === 0) {
        return interaction.reply({ content: 'ℹ️ لا يوجد رتب تفاعلية مفعّلة حالياً.', ephemeral: true });
      }
      const embed = new EmbedBuilder()
        .setTitle('🎭 الرتب التفاعلية الحالية')
        .setColor(COLOR_PRIMARY)
        .setDescription(rows.map(r => `${r.emoji} → <@&${r.role_id}> — [رسالة](https://discord.com/channels/${r.guild_id}/${r.channel_id}/${r.message_id})`).join('\n'))
        .setFooter({ text: `${rows.length} ربط` });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },
};
