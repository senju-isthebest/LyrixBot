const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { requireApplicationReviewer } = require('../../utils/checkAdminUser');
const { addToBlacklist, removeFromBlacklist, getBlacklist, isBlacklisted } = require('../../utils/database');
const { COLOR_SUCCESS, COLOR_ERROR, COLOR_PRIMARY } = require('../../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('apply-blacklist')
    .setDescription('⛔ إدارة القائمة السوداء لنظام التقديم')
    .addSubcommand(sc =>
      sc.setName('add').setDescription('حظر عضو من التقديم')
        .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
        .addStringOption(o => o.setName('reason').setDescription('السبب').setRequired(false)),
    )
    .addSubcommand(sc =>
      sc.setName('remove').setDescription('إزالة عضو من القائمة السوداء')
        .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true)),
    )
    .addSubcommand(sc => sc.setName('list').setDescription('عرض القائمة السوداء الحالية')),

  async execute(interaction) {
    if (!await requireApplicationReviewer(interaction)) return;

    const sub = interaction.options.getSubcommand();

    if (sub === 'add') {
      const target = interaction.options.getUser('member');
      const reason = interaction.options.getString('reason') || 'غير محدد';

      if (isBlacklisted(target.id, interaction.guildId)) {
        return interaction.reply({ content: `⚠️ ${target} موجود بالفعل في القائمة السوداء.`, ephemeral: true });
      }

      addToBlacklist(target.id, interaction.guildId, reason, interaction.user.id);
      const embed = new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setDescription(`⛔ تم حظر ${target} من التقديم على أي قسم.\n**السبب:** ${reason}`);
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'remove') {
      const target = interaction.options.getUser('member');
      const removed = removeFromBlacklist(target.id, interaction.guildId);
      return interaction.reply({
        content: removed ? `✅ تم إزالة ${target} من القائمة السوداء.` : `ℹ️ ${target} غير موجود أصلاً في القائمة السوداء.`,
        ephemeral: true,
      });
    }

    if (sub === 'list') {
      const rows = getBlacklist(interaction.guildId);
      if (rows.length === 0) {
        return interaction.reply({ content: 'ℹ️ القائمة السوداء فارغة حالياً.', ephemeral: true });
      }
      const embed = new EmbedBuilder()
        .setTitle('⛔ القائمة السوداء لنظام التقديم')
        .setColor(COLOR_PRIMARY)
        .setDescription(rows.map((r, i) => `**${i + 1}.** <@${r.user_id}> — ${r.reason || 'بدون سبب'} (بواسطة <@${r.blocked_by}>)`).join('\n'))
        .setFooter({ text: `${rows.length} عضو محظور` });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },
};
