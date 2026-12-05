const { SlashCommandBuilder } = require('discord.js');
const { botT } = require('../../utils/botI18n');
const { isModerator, warnUser, clampReason, describeEscalation } = require('../../utils/moderation');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('warn')
    .setDescription('⚠️ إعطاء تحذير لعضو')
    .addUserOption(o => o.setName('member').setDescription('العضو المراد تحذيره').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('سبب التحذير').setRequired(false)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!isModerator(interaction.member)) {
      return interaction.reply({ content: t('mod.noPermission'), ephemeral: true });
    }

    const target = interaction.options.getUser('member');
    const reason = interaction.options.getString('reason') || t('mod.reasonUnspecified');

    if (target.bot) return interaction.reply({ content: t('mod.cannotWarnBot'), ephemeral: true });
    if (target.id === interaction.user.id) return interaction.reply({ content: t('mod.cannotWarnSelf'), ephemeral: true });

    const result = await warnUser(interaction.guild, target, interaction.user, reason);
    if (!result.ok) return interaction.reply({ content: result.error, ephemeral: true });
    await interaction.reply({ content: `⚠️ ${t('mod.warned', { case: result.caseNumber, user: target, count: result.count })}\n${t('mod.reasonLine', { reason: clampReason(reason) })}${describeEscalation(result.escalation, interaction)}` });
  },
};
