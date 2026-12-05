const { SlashCommandBuilder } = require('discord.js');
const { getConfig } = require('../utils/configResolver');
const { createSuggestion, setSuggestionMessage, getModSettings, getLastSuggestionTime, queueDashboardNotification } = require('../utils/database');
const { buildSuggestionEmbed, buildSuggestionButtons, createSuggestionThread } = require('../utils/suggestionHandler');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('suggest')
    .setDescription('💡 قدّم اقتراحاً لتحسين السيرفر')
    .addStringOption(o => o.setName('content').setDescription('اكتب اقتراحك').setRequired(true)),

  async execute(interaction) {
    const content = interaction.options.getString('content').trim().slice(0, 1000);
    const suggestionsChannelId = getConfig(interaction.guildId, 'SUGGESTIONS_CHANNEL_ID');
    if (!suggestionsChannelId) {
      return interaction.reply({ content: '❌ قناة الاقتراحات غير مضبوطة حالياً. راجع الإدارة.', ephemeral: true });
    }

    const modSettings = getModSettings(interaction.guildId);
    if (modSettings.suggestionCooldownSeconds > 0) {
      const lastTime = getLastSuggestionTime(interaction.guildId, interaction.user.id);
      if (lastTime) {
        const elapsedSec = (Date.now() - new Date(lastTime).getTime()) / 1000;
        const remaining = Math.ceil(modSettings.suggestionCooldownSeconds - elapsedSec);
        if (remaining > 0) {
          return interaction.reply({ content: `⏳ لازم تنتظر **${remaining}** ثانية قبل تقديم اقتراح جديد.`, ephemeral: true });
        }
      }
    }

    const channel = interaction.guild.channels.cache.get(suggestionsChannelId);
    if (!channel) {
      return interaction.reply({ content: '❌ قناة الاقتراحات المضبوطة غير موجودة. راجع الإدارة.', ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    const suggestionId = createSuggestion(interaction.guildId, interaction.user.id, content);
    queueDashboardNotification(interaction.guildId, 'new_suggestion', '💡 اقتراح جديد', content.slice(0, 100), 'info');
    const suggestion = { id: suggestionId, user_id: interaction.user.id, content, status: 'pending' };
    const counts = { up: 0, down: 0 };

    const embed = buildSuggestionEmbed(suggestion, interaction.user, counts);
    const buttons = buildSuggestionButtons(suggestionId, counts, false, interaction);

    const msg = await channel.send({ embeds: [embed], components: [buttons] }).catch(() => null);
    if (msg) {
      setSuggestionMessage(suggestionId, channel.id, msg.id);
      await createSuggestionThread(msg, suggestionId); // ثريد نقاش تلقائي
    }

    await interaction.editReply({ content: `✅ تم إرسال اقتراحك #${suggestionId} في ${channel}!` });
  },
};
