const { SlashCommandBuilder } = require('discord.js');
const { botT } = require('../../utils/botI18n');
const { isModerator, untimeoutUser } = require('../../utils/moderation');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('untimeout')
    .setDescription('✅ إلغاء تايم آوت عن عضو')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('السبب').setRequired(false)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!isModerator(interaction.member)) {
      return interaction.reply({ content: t('mod.noPermission'), ephemeral: true });
    }

    const target = interaction.options.getUser('member');
    const reason = interaction.options.getString('reason') || t('mod.reasonUnspecified');

    await interaction.deferReply();
    const result = await untimeoutUser(interaction.guild, target, interaction.user, reason);
    if (!result.ok) return interaction.editReply({ content: result.error });

    await interaction.editReply({ content: `✅ ${t('mod.untimedOut', { user: target })}` });
  },
};
