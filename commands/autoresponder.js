const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { addAutoResponse, removeAutoResponse, getAutoResponses } = require('../utils/database');
const { COLOR_SUCCESS, COLOR_PRIMARY } = require('../utils/config');
const { refreshAutoResponseCache } = require('../utils/autoResponder');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('autoresponder')
    .setDescription('🤖 إدارة الردود التلقائية')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sc =>
      sc.setName('add').setDescription('إضافة رد تلقائي جديد')
        .addStringOption(o => o.setName('trigger').setDescription('الكلمة/الجملة المحفّزة').setRequired(true))
        .addStringOption(o => o.setName('response').setDescription('الرد').setRequired(true))
        .addStringOption(o =>
          o.setName('match_type').setDescription('نوع التطابق').setRequired(false)
            .addChoices({ name: 'يحتوي على', value: 'contains' }, { name: 'مطابقة تامة', value: 'exact' }),
        ),
    )
    .addSubcommand(sc =>
      sc.setName('remove').setDescription('حذف رد تلقائي')
        .addIntegerOption(o => o.setName('id').setDescription('رقم الرد (من /autoresponder list)').setRequired(true)),
    )
    .addSubcommand(sc => sc.setName('list').setDescription('عرض كل الردود التلقائية')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'add') {
      const trigger = interaction.options.getString('trigger').trim().slice(0, 100);
      const response = interaction.options.getString('response').trim().slice(0, 1500);
      const matchType = interaction.options.getString('match_type') || 'contains';

      const id = addAutoResponse(interaction.guildId, trigger, response, matchType, interaction.user.id);
      refreshAutoResponseCache(interaction.guildId);

      const embed = new EmbedBuilder()
        .setColor(COLOR_SUCCESS)
        .setDescription(`✅ تم إضافة رد تلقائي #${id}\n**المحفّز:** \`${trigger}\` (${matchType === 'exact' ? 'مطابقة تامة' : 'يحتوي على'})`);
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'remove') {
      const id = interaction.options.getInteger('id');
      const removed = removeAutoResponse(id, interaction.guildId);
      refreshAutoResponseCache(interaction.guildId);
      return interaction.reply({
        content: removed ? `✅ تم حذف الرد #${id}.` : `ℹ️ ما لقيت رد بهذا الرقم.`,
        ephemeral: true,
      });
    }

    if (sub === 'list') {
      const rows = getAutoResponses(interaction.guildId);
      if (rows.length === 0) return interaction.reply({ content: 'ℹ️ لا يوجد ردود تلقائية مضبوطة بعد.', ephemeral: true });

      const embed = new EmbedBuilder()
        .setTitle('🤖 الردود التلقائية')
        .setColor(COLOR_PRIMARY)
        .setDescription(rows.map(r => `**#${r.id}** \`${r.trigger}\` (${r.match_type === 'exact' ? 'تام' : 'يحتوي'}) → ${r.response.slice(0, 60)}${r.response.length > 60 ? '...' : ''}`).join('\n'))
        .setFooter({ text: `${rows.length} رد` });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },
};
