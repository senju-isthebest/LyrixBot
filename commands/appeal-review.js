const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { getGuildBanAppeals, resolveBanAppeal, getBanAppealById } = require('../utils/database');
const { unbanUser } = require('../utils/moderation');
const { COLOR_PRIMARY, COLOR_SUCCESS, COLOR_ERROR } = require('../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('appeal-review')
    .setDescription('📮 مراجعة طلبات استئناف الحظر')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sc => sc
      .setName('list')
      .setDescription('عرض الطلبات المعلّقة'))
    .addSubcommand(sc => sc
      .setName('approve')
      .setDescription('قبول طلب استئناف (يفك الحظر تلقائياً)')
      .addIntegerOption(o => o.setName('id').setDescription('رقم الطلب').setRequired(true))
      .addStringOption(o => o.setName('note').setDescription('ملاحظة (اختياري)').setRequired(false)))
    .addSubcommand(sc => sc
      .setName('deny')
      .setDescription('رفض طلب استئناف')
      .addIntegerOption(o => o.setName('id').setDescription('رقم الطلب').setRequired(true))
      .addStringOption(o => o.setName('note').setDescription('سبب الرفض').setRequired(false))),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'list') {
      const appeals = getGuildBanAppeals(interaction.guild.id, 'pending');
      if (appeals.length === 0) return interaction.reply({ content: '📭 ما فيه طلبات استئناف معلّقة.', ephemeral: true });

      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle('📮 طلبات استئناف معلّقة')
        .setDescription(appeals.map(a => `**#${a.id}** <@${a.user_id}> — ${a.reason.slice(0, 100)}`).join('\n\n'));
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    const id = interaction.options.getInteger('id');
    const note = interaction.options.getString('note') || null;
    const appeal = getBanAppealById(id);

    if (!appeal || appeal.guild_id !== interaction.guild.id) {
      return interaction.reply({ content: '❌ ما لقيت طلب بهذا الرقم.', ephemeral: true });
    }

    if (sub === 'approve') {
      await interaction.deferReply();
      const resolved = resolveBanAppeal(id, interaction.guild.id, 'approved', interaction.user.id, note);
      if (!resolved) return interaction.editReply({ content: '⚠️ هذا الطلب تمت معالجته مسبقاً.' });

      const unbanResult = await unbanUser(interaction.guild, appeal.user_id, interaction.user, `قبول استئناف #${id}${note ? `: ${note}` : ''}`);
      return interaction.editReply({
        content: unbanResult.ok
          ? `✅ تم قبول الاستئناف #${id} وفك حظر <@${appeal.user_id}>.`
          : `⚠️ تم قبول الاستئناف لكن فشل فك الحظر تلقائياً: ${unbanResult.error}`,
      });
    }

    if (sub === 'deny') {
      const resolved = resolveBanAppeal(id, interaction.guild.id, 'denied', interaction.user.id, note);
      return interaction.reply({
        content: resolved ? `❌ تم رفض الاستئناف #${id}.` : '⚠️ هذا الطلب تمت معالجته مسبقاً.',
        ephemeral: true,
      });
    }
  },
};
