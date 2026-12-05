const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getUserAchievementsWithDetails } = require('../utils/achievements');
const { COLOR_GOLD } = require('../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('achievements')
    .setDescription('🏅 شوف إنجازاتك أو إنجازات عضو ثاني')
    .addUserOption(o => o.setName('member').setDescription('العضو (اختياري)').setRequired(false)),

  async execute(interaction) {
    const target = interaction.options.getUser('member') || interaction.user;
    if (target.bot) return interaction.reply({ content: '❌ البوتات ما عندها إنجازات.', ephemeral: true });

    const list = getUserAchievementsWithDetails(target.id, interaction.guild.id);
    const earned = list.filter(a => a.earned);
    const locked = list.filter(a => !a.earned);

    const embed = new EmbedBuilder()
      .setColor(COLOR_GOLD)
      .setAuthor({ name: `إنجازات ${target.username}`, iconURL: target.displayAvatarURL({ dynamic: true }) })
      .setDescription(
        earned.length > 0
          ? earned.map(a => `${a.icon} **${a.name}** — ${a.description}`).join('\n')
          : 'لا يوجد إنجازات محقّقة بعد.'
      )
      .setFooter({ text: `${earned.length}/${list.length} إنجاز محقّق` })
      .setTimestamp();

    if (locked.length > 0) {
      embed.addFields({
        name: '🔒 إنجازات لم تُحقّق بعد',
        value: locked.map(a => `${a.icon} ${a.name}`).join(' • '),
      });
    }

    await interaction.reply({ embeds: [embed], ephemeral: true });
  },
};
