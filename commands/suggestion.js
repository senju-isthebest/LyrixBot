const { SlashCommandBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { getSuggestion, deleteSuggestion } = require('../utils/database');
const { isApplicationReviewer } = require('../utils/checkAdminUser');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('suggestion')
    .setDescription('💡 إدارة اقتراح')
    .addSubcommand(sc => sc
      .setName('delete')
      .setDescription('حذف اقتراح (صاحبه فقط لو معلّق، أو الإدارة بأي وقت)')
      .addIntegerOption(o => o.setName('id').setDescription('رقم الاقتراح').setRequired(true))),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    const sub = interaction.options.getSubcommand();
    if (sub !== 'delete') return;

    const id = interaction.options.getInteger('id');
    const suggestion = getSuggestion(id);
    if (!suggestion || suggestion.guild_id !== interaction.guild.id) {
      return interaction.reply({ content: t('suggestion.notFound'), ephemeral: true });
    }

    const isOwner = suggestion.user_id === interaction.user.id;
    const isStaff = isApplicationReviewer(interaction.member);

    if (!isStaff && !(isOwner && suggestion.status === 'pending')) {
      return interaction.reply({
        content: t('suggestion.cannotDelete'),
        ephemeral: true,
      });
    }

    // احذف رسالة الاقتراح والثريد المرتبط لو موجودين
    if (suggestion.channel_id && suggestion.message_id) {
      const channel = interaction.guild.channels.cache.get(suggestion.channel_id);
      const msg = channel ? await channel.messages.fetch(suggestion.message_id).catch(() => null) : null;
      if (msg) await msg.delete().catch(() => {});
    }
    if (suggestion.thread_id) {
      const thread = interaction.guild.channels.cache.get(suggestion.thread_id);
      if (thread) await thread.delete().catch(() => {});
    }

    deleteSuggestion(id, interaction.guild.id);
    await interaction.reply({ content: t('suggestion.deleted', { id }), ephemeral: true });
  },
};
