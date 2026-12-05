const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { addStaffNote, getStaffNotes, removeStaffNote } = require('../utils/database');
const { isModerator } = require('../utils/moderation');
const { COLOR_PRIMARY } = require('../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('note')
    .setDescription('📝 ملاحظات ستاف خاصة على عضو (غير مرئية له)')
    .addSubcommand(sc => sc
      .setName('add')
      .setDescription('إضافة ملاحظة')
      .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
      .addStringOption(o => o.setName('content').setDescription('الملاحظة').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('list')
      .setDescription('عرض ملاحظات عضو')
      .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('remove')
      .setDescription('حذف ملاحظة برقمها')
      .addIntegerOption(o => o.setName('id').setDescription('رقم الملاحظة').setRequired(true))),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!isModerator(interaction.member)) {
      return interaction.reply({ content: t('note.noPermission'), ephemeral: true });
    }

    const sub = interaction.options.getSubcommand();

    if (sub === 'add') {
      const target = interaction.options.getUser('member');
      const content = interaction.options.getString('content');
      const id = addStaffNote(interaction.guild.id, target.id, interaction.user.id, content);
      return interaction.reply({ content: t('note.saved', { id, user: target }), ephemeral: true });
    }

    if (sub === 'list') {
      const target = interaction.options.getUser('member');
      const notes = getStaffNotes(interaction.guild.id, target.id);
      if (notes.length === 0) return interaction.reply({ content: t('note.none', { user: target }), ephemeral: true });

      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(t('note.title', { tag: target.tag }))
        .setDescription(notes.map(n => `**#${n.id}** — ${n.content}\nبواسطة <@${n.author_id}> • <t:${Math.floor(new Date(n.created_at).getTime() / 1000)}:R>`).join('\n\n'));
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'remove') {
      const id = interaction.options.getInteger('id');
      const removed = removeStaffNote(id, interaction.guild.id);
      return interaction.reply({ content: removed ? t('note.deleted', { id }) : t('note.notFound'), ephemeral: true });
    }
  },
};
