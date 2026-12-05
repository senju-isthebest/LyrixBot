const { SlashCommandBuilder, AttachmentBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { getUser, getUserRank } = require('../utils/database');
const { generateRankCard } = require('../utils/rankCard');
const { getMemberCurrentTier } = require('../utils/promotionChecker');
const { getConfig } = require('../utils/configResolver');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('rank')
    .setDescription('🎴 بطاقة رتبتك المرئية')
    .addUserOption(o => o.setName('member').setDescription('العضو (اختياري)').setRequired(false)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    const target = interaction.options.getUser('member') || interaction.user;
    if (target.bot) return interaction.reply({ content: t('rank.botsNoRanks'), ephemeral: true });

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) return interaction.reply({ content: t('rank.memberNotFound'), ephemeral: true });

    await interaction.deferReply();

    const userData = getUser(target.id, interaction.guild.id);
    const rank = userData.points > 0 ? getUserRank(target.id, interaction.guild.id) : null;
    const { tier, nextTier } = getMemberCurrentTier(member);

    let progress = 0;
    if (tier?.points_required) {
      progress = Math.min(1, userData.points / tier.points_required);
    }

    try {
      const buffer = await generateRankCard({
        username: member.displayName,
        avatarUrl: target.displayAvatarURL({ extension: 'png', size: 256 }),
        points: userData.points,
        rank,
        tierName: tier?.name || null,
        progress,
        theme: getConfig(interaction.guild.id, 'RANK_CARD_THEME'),
      });

      const attachment = new AttachmentBuilder(buffer, { name: 'rank-card.png' });
      await interaction.editReply({ files: [attachment] });
    } catch (err) {
      console.error('[Rank Card]', err);
      await interaction.editReply({ content: t('rank.cardError') });
    }
  },
};
