const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { addCannedResponse, getCannedResponse, getGuildCannedResponses, removeCannedResponse } = require('../utils/database');
const { isModerator } = require('../utils/moderation');
const { COLOR_PRIMARY } = require('../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('tag')
    .setDescription('🏷️ ردود جاهزة (Canned Responses) لتسريع الرد بالتذاكر')
    .addSubcommand(sc => sc
      .setName('use')
      .setDescription('إرسال رد جاهز')
      .addStringOption(o => o.setName('name').setDescription('اسم الرد').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('create')
      .setDescription('إنشاء/تعديل رد جاهز')
      .addStringOption(o => o.setName('name').setDescription('اسم الرد').setRequired(true))
      .addStringOption(o => o.setName('content').setDescription('محتوى الرد').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('list')
      .setDescription('عرض كل الردود الجاهزة'))
    .addSubcommand(sc => sc
      .setName('delete')
      .setDescription('حذف رد جاهز')
      .addStringOption(o => o.setName('name').setDescription('اسم الرد').setRequired(true))),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'use') {
      const name = interaction.options.getString('name');
      const tag = getCannedResponse(interaction.guild.id, name);
      if (!tag) return interaction.reply({ content: `❌ ما لقيت رد باسم "${name}".`, ephemeral: true });
      return interaction.reply({ content: tag.content });
    }

    if (!isModerator(interaction.member)) {
      return interaction.reply({ content: '❌ ما عندك صلاحية تدير الردود الجاهزة.', ephemeral: true });
    }

    if (sub === 'create') {
      const name = interaction.options.getString('name');
      const content = interaction.options.getString('content');
      addCannedResponse(interaction.guild.id, name, content, interaction.user.id);
      return interaction.reply({ content: `✅ تم حفظ الرد الجاهز \`${name}\`.`, ephemeral: true });
    }

    if (sub === 'list') {
      const tags = getGuildCannedResponses(interaction.guild.id);
      if (tags.length === 0) return interaction.reply({ content: '📭 ما فيه ردود جاهزة بعد.', ephemeral: true });

      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle('🏷️ الردود الجاهزة')
        .setDescription(tags.map(t => `\`${t.tag}\` — ${t.content.slice(0, 60)}${t.content.length > 60 ? '...' : ''}`).join('\n'));
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'delete') {
      const name = interaction.options.getString('name');
      const tags = getGuildCannedResponses(interaction.guild.id);
      const found = tags.find(t => t.tag === name.toLowerCase());
      const removed = found ? removeCannedResponse(found.id, interaction.guild.id) : false;
      return interaction.reply({ content: removed ? `✅ تم حذف الرد \`${name}\`.` : '❌ ما لقيت هذا الرد.', ephemeral: true });
    }
  },
};
