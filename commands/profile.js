const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getUser, getUserRank }             = require('../utils/database');
const { COLOR_PRIMARY, COLOR_ERROR, MESSAGES_PER_POINT, VOICE_MINUTES_PER_POINT, ALLOWED_VIEW_ROLE_IDS } = require('../utils/config');
const { getConfig }                        = require('../utils/configResolver');
const { hasAllowedRole }                   = require('../utils/checkAdminUser');
const { applyGuildBranding }               = require('../utils/guildBranding');

function progressBar(current, total, length = 12) {
  const filled = Math.round((current / total) * length);
  const empty  = length - filled;
  return '█'.repeat(filled) + '░'.repeat(empty);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('profile')
    .setDescription('شوف بروفايلك أو بروفايل اداري ثاني')
    .addUserOption(o =>
      o.setName('user').setDescription('الاداري (اختياري)').setRequired(false)
    ),

  async execute(interaction) {
    const allowedViewRoleIds = getConfig(interaction.guild?.id, 'ALLOWED_VIEW_ROLE_IDS') || ALLOWED_VIEW_ROLE_IDS || [];
    if (allowedViewRoleIds.length > 0) {
      const hasRole = interaction.member.roles.cache.some(r => allowedViewRoleIds.includes(r.id));
      if (!hasRole) {
        const embed = new EmbedBuilder()
          .setColor(COLOR_ERROR)
          .setDescription('❌ ما عندك صلاحية استخدام هذا الأمر.');
        return interaction.reply({ embeds: [embed], ephemeral: true });
      }
    }


    const target = interaction.options.getUser('user') || interaction.user;

    if (target.bot) {
      return interaction.reply({ content: '❌ البوتات ما عندها نقاط.', ephemeral: true });
    }

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) {
      return interaction.reply({ content: '❌ ما قدرت أجد هذا العضو.', ephemeral: true });
    }

    if (!hasAllowedRole(member)) {
      return interaction.reply({ content: '❌ هذا العضو لا يملك الرتبة المسموح لها بالمتابعة.', ephemeral: true });
    }

    const data = getUser(target.id, interaction.guild.id);
    const rank = getUserRank(target.id, interaction.guild.id);

    const msgProgress  = data.message_count % MESSAGES_PER_POINT;
    const msgBar       = progressBar(msgProgress, MESSAGES_PER_POINT);

    const voiceProgress      = data.voice_minutes % VOICE_MINUTES_PER_POINT;
    const voiceTotalHours    = Math.floor(data.voice_minutes / 60);
    const voiceTotalMins     = data.voice_minutes % 60;
    const voiceProgressHours = Math.floor(voiceProgress / 60);
    const voiceProgressMins  = voiceProgress % 60;
    const voiceBar           = progressBar(voiceProgress, VOICE_MINUTES_PER_POINT);

    const embed = new EmbedBuilder()
      .setColor(COLOR_PRIMARY)
      .setAuthor({ name: member.displayName, iconURL: target.displayAvatarURL() })
      .setTitle('📊 البروفايل')
      .setThumbnail(target.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: '⭐ النقاط الكلية', value: `**${data.points.toLocaleString()}** نقطة`, inline: true },
        { name: '🏅 الترتيب', value: `**#${rank}**`, inline: true },
        { name: '\u200B', value: '\u200B', inline: true },
        { name: '💬 تقدم الرسائل', value: `${msgBar}\n**${msgProgress}** / **${MESSAGES_PER_POINT}** رسالة\nإجمالي: ${data.message_count.toLocaleString()} رسالة`, inline: false },
        { name: '🎙️ تقدم الفويس', value: `${voiceBar}\n**${voiceProgressHours}س ${voiceProgressMins}د** / **10س**\nإجمالي: ${voiceTotalHours}س ${voiceTotalMins}د`, inline: false },
      )
      .setFooter({ text: interaction.guild.name })
      .setTimestamp();

    applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_PRIMARY, footer: interaction.guild.name });

    await interaction.reply({ embeds: [embed] });
  }
};
