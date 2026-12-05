const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { getInviteCountForUser, getInviteLeaderboard } = require('../utils/database');
const { COLOR_PRIMARY } = require('../utils/config');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('invites')
    .setDescription('🔗 عرض عدد الدعوات')
    .addSubcommand(sc => sc
      .setName('check')
      .setDescription('عرض عدد دعوات عضو (أو أنت)')
      .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(false)))
    .addSubcommand(sc => sc
      .setName('leaderboard')
      .setDescription('أفضل الأعضاء دعوةً')),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    const sub = interaction.options.getSubcommand();

    if (sub === 'check') {
      const target = interaction.options.getUser('member') || interaction.user;
      const count = getInviteCountForUser(interaction.guild.id, target.id);
      return interaction.reply({ content: t('invites.count', { user: target, count }) });
    }

    if (sub === 'leaderboard') {
      const rows = getInviteLeaderboard(interaction.guild.id, 10);
      if (rows.length === 0) return interaction.reply({ content: t('invites.none') });

      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(t('invites.title'))
        .setDescription(rows.map((r, i) => `**${i + 1}.** <@${r.inviter_id}> — **${r.invite_count}** دعوة`).join('\n'))
        .setTimestamp();
      applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_PRIMARY });
      return interaction.reply({ embeds: [embed] });
    }
  },
};
