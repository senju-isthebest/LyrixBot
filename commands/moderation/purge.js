const { SlashCommandBuilder } = require('discord.js');
const { botT } = require('../../utils/botI18n');
const { isModerator, purgeMessages } = require('../../utils/moderation');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('purge')
    .setDescription('🧹 حذف عدة رسائل من القناة دفعة وحدة')
    .addIntegerOption(o => o.setName('amount').setDescription('عدد الرسائل (1-100)').setMinValue(1).setMaxValue(100).setRequired(true))
    .addUserOption(o => o.setName('member').setDescription('احذف من هذا العضو فقط').setRequired(false)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!isModerator(interaction.member)) {
      return interaction.reply({ content: t('mod.noPermission'), ephemeral: true });
    }

    const amount = interaction.options.getInteger('amount');
    const target = interaction.options.getUser('member');

    await interaction.deferReply({ ephemeral: true });
    const result = await purgeMessages(interaction.channel, interaction.user, amount, target);
    if (!result.ok) return interaction.editReply({ content: result.error });

    await interaction.editReply({ content: `🧹 ${t('mod.purged', { count: result.deletedCount })}` });
  },
};
