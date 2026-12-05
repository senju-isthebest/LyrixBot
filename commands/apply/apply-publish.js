const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { getResultsChannelId } = require('../../utils/applyConfig');
const { requireApplicationReviewer } = require('../../utils/checkAdminUser');
const { getUnpublishedAcceptedApplications, claimUnpublishedAcceptedApplications, releaseApplicationsClaim, addActivityFeedEntry, addNotification } = require('../../utils/database');
const { COLOR_GOLD } = require('../../utils/config');
const { applyGuildBranding } = require('../../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('apply-publish')
    .setDescription('📢 نشر إعلان دوري بالمقبولين الجدد (اللي ما تم الإعلان عنهم بعد)'),

  async execute(interaction) {
    if (!await requireApplicationReviewer(interaction)) return;

    await interaction.deferReply({ ephemeral: true });

    if (getUnpublishedAcceptedApplications(interaction.guildId).length === 0) {
      return interaction.editReply({ content: 'ℹ️ لا يوجد مقبولين جدد لم يُعلن عنهم بعد.' });
    }

    const resultsChannelId = getResultsChannelId(interaction.guildId);
    const resultsChannel = interaction.guild.channels.cache.get(resultsChannelId);
    if (!resultsChannel) {
      return interaction.editReply({ content: `❌ قناة الإعلانات العامة غير موجودة (\`${resultsChannelId}\`). اضبطها بإعدادات النظام (System Config).` });
    }

    const newlyAccepted = claimUnpublishedAcceptedApplications(interaction.guildId);
    if (newlyAccepted.length === 0) {
      return interaction.editReply({ content: 'ℹ️ لا يوجد مقبولين جدد لم يُعلن عنهم بعد (ربما نُشروا للتو).' });
    }

    const lines = newlyAccepted.map((app, i) => `**${i + 1}•** <@${app.user_id}>`);
    const formatted = lines.join('\n--- \n');

    const embed = new EmbedBuilder()
      .setTitle('🎉 مبروك للمقبولين الجدد!')
      .setDescription(formatted)
      .setColor(COLOR_GOLD)
      .setThumbnail(interaction.guild.iconURL({ dynamic: true }))
      .setFooter({ text: `${newlyAccepted.length} عضو جديد انضم للطاقم` })
      .setTimestamp();

    applyGuildBranding(embed, interaction.guildId, { fallbackColor: COLOR_GOLD, footer: `${newlyAccepted.length} عضو جديد انضم للطاقم` });

    try {
      await resultsChannel.send({
        content: '@everyone',
        embeds: [embed],
        allowedMentions: { parse: ['everyone'] },
      });
    } catch (err) {
      releaseApplicationsClaim(newlyAccepted.map(a => a.id), interaction.guildId);
      return interaction.editReply({ content: '❌ فشل إرسال الإعلان (تحقق من صلاحيات البوت بالقناة). لم يُعلَّم أحد كمنشور — أعد المحاولة.' });
    }

    addActivityFeedEntry(interaction.guildId, `تم نشر دفعة جديدة من ${newlyAccepted.length} عضو مقبول 📢`, '📢');
    addNotification(interaction.guildId, null, '📢 دفعة جديدة من المقبولين', `تم الإعلان عن ${newlyAccepted.length} عضو مقبول جديد`, 'success');

    await interaction.editReply({ content: `✅ تم نشر إعلان بـ **${newlyAccepted.length}** عضو مقبول في ${resultsChannel}، ولن يُعاد ذكرهم في أي إعلان قادم.` });
  },
};
