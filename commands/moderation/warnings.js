const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { botT } = require('../../utils/botI18n');
const { isModerator, listWarnings, clearUserWarnings, removeOneWarning, formatWarningList } = require('../../utils/moderation');
const { COLOR_PRIMARY, COLOR_SUCCESS, COLOR_ERROR } = require('../../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('warnings')
    .setDescription('📋 إدارة تحذيرات الأعضاء')
    .addSubcommand(sc => sc
      .setName('list')
      .setDescription('عرض تحذيرات عضو')
      .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('remove')
      .setDescription('حذف تحذير واحد برقمه')
      .addIntegerOption(o => o.setName('id').setDescription('رقم التحذير').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('clear')
      .setDescription('مسح كل تحذيرات عضو')
      .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!isModerator(interaction.member)) {
      return interaction.reply({ content: t('mod.noPermission'), ephemeral: true });
    }

    const sub = interaction.options.getSubcommand();

    if (sub === 'list') {
      const target = interaction.options.getUser('member');
      const warnings = listWarnings(interaction.guild.id, target.id);
      if (warnings.length === 0) {
        return interaction.reply({ content: `✅ ${t('mod.noActiveWarnings', { user: target })}`, ephemeral: true });
      }
      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(`⚠️ ${t('mod.warningsTitle', { tag: target.tag })}`)
        .setThumbnail(target.displayAvatarURL())
        .setDescription(formatWarningList(warnings, w => `**#${w.id}** — ${w.reason}\n${t('txc.byUser', { user: `<@${w.moderator_id}>` })} • <t:${Math.floor(new Date(w.created_at).getTime() / 1000)}:R>`, 3800, interaction).join('\n\n'))
        .setFooter({ text: t('case.total', { count: warnings.length }) });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'remove') {
      const id = interaction.options.getInteger('id');
      const removed = removeOneWarning(id, interaction.guild.id);
      return interaction.reply({
        content: removed ? `✅ ${t('mod.warningDeleted', { id })}` : `❌ ${t('mod.warningNotFound')}`,
        ephemeral: true,
      });
    }

    if (sub === 'clear') {
      const target = interaction.options.getUser('member');
      const result = await clearUserWarnings(interaction.guild, target, interaction.user);
      return interaction.reply({ content: `🧹 ${t('mod.warningsCleared', { count: result.removed, user: target })}` });
    }
  },
};
