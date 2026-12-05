const { SlashCommandBuilder } = require('discord.js');
const { botT } = require('../../utils/botI18n');
const { isModerator, timeoutUser, clampReason } = require('../../utils/moderation');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('timeout')
    .setDescription('⏱️ إعطاء عضو تايم آوت')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addStringOption(o => o.setName('duration').setDescription('المدة — مثال: 10m, 2h, 1d').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('السبب').setRequired(false)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!isModerator(interaction.member)) {
      return interaction.reply({ content: t('mod.noPermission'), ephemeral: true });
    }

    const target = interaction.options.getUser('member');
    const duration = interaction.options.getString('duration');
    const reason = interaction.options.getString('reason') || t('mod.reasonUnspecified');

    if (target.id === interaction.user.id) return interaction.reply({ content: t('mod.cannotTimeoutSelf'), ephemeral: true });

    await interaction.deferReply();
    const result = await timeoutUser(interaction.guild, target, interaction.user, duration, reason);
    if (!result.ok) return interaction.editReply({ content: result.error });

    await interaction.editReply({ content: `⏱️ ${t('mod.timedOut', { case: result.caseNumber, user: target, duration })}\n${t('mod.reasonLine', { reason: clampReason(reason) })}` });
  },
};
