const {
  SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType,
} = require('discord.js');
const { botT } = require('../utils/botI18n');
const { COLOR_PRIMARY } = require('../utils/config');
const { getConfig } = require('../utils/configResolver');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setup-tickets')
    .setDescription('🎫 إرسال بانل فتح التذاكر')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addChannelOption(o =>
      o.setName('channel').setDescription('الروم اللي بينرسل فيها البانل').addChannelTypes(ChannelType.GuildText).setRequired(true),
    )
    .addStringOption(o => o.setName('title').setDescription('عنوان مخصّص (اختياري)').setRequired(false))
    .addStringOption(o => o.setName('description').setDescription('وصف مخصّص (اختياري)').setRequired(false)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!getConfig(interaction.guildId, 'TICKET_CATEGORY_ID')) {
      return interaction.reply({
        content: t('setupTickets.needCategory'),
        ephemeral: true,
      });
    }

    const channel = interaction.options.getChannel('channel');
    const embed = new EmbedBuilder()
      .setTitle(interaction.options.getString('title') || t('setupTickets.defaultTitle'))
      .setDescription(interaction.options.getString('description') || 'تحتاج مساعدة؟ اضغط الزر تحت وبنفتح لك روم خاص مع فريق الدعم.')
      .setTimestamp();
    applyGuildBranding(embed, interaction.guildId, { fallbackColor: COLOR_PRIMARY });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket_open').setLabel(t('setupTickets.openButton')).setStyle(ButtonStyle.Primary),
    );

    await channel.send({ embeds: [embed], components: [row] });
    await interaction.reply({ content: t('setupTickets.sent', { channel }), ephemeral: true });
  },
};
