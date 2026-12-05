const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType,
} = require('discord.js');
const { botT } = require('../../utils/botI18n');
const { buildApplyPanel } = require('../../utils/applyPanel');
const { setApplyPanelRef, setApplyOpen } = require('../../utils/database');
const { requireApplicationReviewer } = require('../../utils/checkAdminUser');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setup-apply')
    .setDescription('📋 إرسال بانل التقديم في روم معينة')
    .addChannelOption(o =>
      o.setName('channel')
        .setDescription('الروم اللي بينرسل فيها بانل التقديم')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true),
    ),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!await requireApplicationReviewer(interaction)) return;

    const channel = interaction.options.getChannel('channel');

    // التقديم يبدأ مفتوحاً افتراضياً عند إعداد بانل جديد
    setApplyOpen(interaction.guild.id, true);

    const payload = buildApplyPanel(true, interaction.guild.id);
    const sentMsg = await channel.send(payload);
    setApplyPanelRef(interaction.guild.id, channel.id, sentMsg.id);

    await interaction.reply({ content: t('setupApply.sent', { channel }), ephemeral: true });
  },
};
