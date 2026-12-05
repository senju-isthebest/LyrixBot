const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { getResultsChannelId } = require('../../utils/applyConfig');
const { requireApplicationReviewer } = require('../../utils/checkAdminUser');
const { getApplySettings, setApplyOpen, addActivityFeedEntry, addNotification } = require('../../utils/database');
const { buildApplyPanel } = require('../../utils/applyPanel');
const { COLOR_SUCCESS, COLOR_ERROR } = require('../../utils/config');
const { applyGuildBranding } = require('../../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('apply-toggle')
    .setDescription('🔓🔒 فتح أو إغلاق باب التقديم')
    .addStringOption(o =>
      o.setName('state').setDescription('الحالة الجديدة').setRequired(true)
        .addChoices(
          { name: 'فتح', value: 'open' },
          { name: 'إغلاق', value: 'close' },
        ),
    ),

  async execute(interaction) {
    if (!await requireApplicationReviewer(interaction)) return;

    const state  = interaction.options.getString('state');
    const isOpen = state === 'open';

    await interaction.deferReply({ ephemeral: true });

    setApplyOpen(interaction.guildId, isOpen);
    const settings = getApplySettings(interaction.guildId);

    let panelUpdated = false;
    if (settings.panel_channel_id && settings.panel_message_id) {
      const panelChannel = interaction.guild.channels.cache.get(settings.panel_channel_id);
      const panelMsg = await panelChannel?.messages.fetch(settings.panel_message_id).catch(() => null);
      if (panelMsg) {
        await panelMsg.edit(buildApplyPanel(isOpen, interaction.guildId)).catch(() => {});
        panelUpdated = true;
      }
    }

    if (isOpen) {
      const resultsChannel = interaction.guild.channels.cache.get(getResultsChannelId(interaction.guildId));
      if (resultsChannel) {
        const panelMention = settings.panel_channel_id ? `<#${settings.panel_channel_id}>` : 'قناة التقديم';
        const embed = new EmbedBuilder()
          .setTitle('📢 فتحنا باب التقديم!')
          .setDescription(`فتحنا التقديم من جديد 🎉\nتقدر تقدم الحين من خلال ${panelMention}`)
          .setColor(COLOR_SUCCESS)
          .setTimestamp();
        applyGuildBranding(embed, interaction.guildId, { fallbackColor: COLOR_SUCCESS });
        await resultsChannel.send({ embeds: [embed] }).catch(() => {});
      }
    }

    await interaction.editReply({
      content: isOpen
        ? `🔓 تم فتح باب التقديم${panelUpdated ? ' وتفعيل الأزرار' : ''}.`
        : `🔒 تم إغلاق باب التقديم${panelUpdated ? ' وتعطيل الأزرار' : ''}.`,
    });

    addActivityFeedEntry(interaction.guildId, isOpen ? 'تم فتح باب التقديم 🔓' : 'تم إغلاق باب التقديم 🔒', isOpen ? '🔓' : '🔒');
    addNotification(interaction.guildId, null, isOpen ? '🔓 فُتح التقديم' : '🔒 أُغلق التقديم', null, isOpen ? 'success' : 'warning');
  },
};
