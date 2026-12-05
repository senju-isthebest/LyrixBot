const { SlashCommandBuilder } = require('discord.js');
const { botT } = require('../../utils/botI18n');
const { isBanModerator, unbanUser } = require('../../utils/moderation');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unban')
    .setDescription('✅ إلغاء حظر حساب')
    .addStringOption(o => o.setName('user_id').setDescription('آيدي الحساب المحظور').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('السبب').setRequired(false)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!isBanModerator(interaction.member)) {
      return interaction.reply({ content: t('mod.noPermission'), ephemeral: true });
    }

    const userId = interaction.options.getString('user_id').trim();
    const reason = interaction.options.getString('reason') || t('mod.reasonUnspecified');

    if (!/^\d{15,25}$/.test(userId)) {
      return interaction.reply({ content: t('mod.invalidId'), ephemeral: true });
    }

    await interaction.deferReply();
    const result = await unbanUser(interaction.guild, userId, interaction.user, reason);
    if (!result.ok) return interaction.editReply({ content: result.error });

    await interaction.editReply({ content: `✅ ${t('mod.unbanned', { case: result.caseNumber, user: `<@${userId}>` })}` });
  },
};
