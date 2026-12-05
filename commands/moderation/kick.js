const { SlashCommandBuilder } = require('discord.js');
const { botT } = require('../../utils/botI18n');
const { isModerator, kickUser, clampReason } = require('../../utils/moderation');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('kick')
    .setDescription('👢 طرد عضو من السيرفر')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('السبب').setRequired(false)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!isModerator(interaction.member)) {
      return interaction.reply({ content: t('mod.noPermission'), ephemeral: true });
    }

    const target = interaction.options.getUser('member');
    const reason = interaction.options.getString('reason') || t('mod.reasonUnspecified');

    if (target.id === interaction.user.id) return interaction.reply({ content: t('mod.cannotKickSelf'), ephemeral: true });

    await interaction.deferReply();
    const result = await kickUser(interaction.guild, target, interaction.user, reason);
    if (!result.ok) return interaction.editReply({ content: result.error });

    await interaction.editReply({ content: `👢 ${t('mod.kicked', { case: result.caseNumber, user: target.tag })}\n${t('mod.reasonLine', { reason: clampReason(reason) })}` });
  },
};
