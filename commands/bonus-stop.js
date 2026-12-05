const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { COLOR_SUCCESS } = require('../utils/config');
const { stopBonus } = require('../utils/bonusManager');
const { hasBonusPermission, errorEmbed } = require('./bonus');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('points-bonus-stop')
    .setDescription('إيقاف مضاعف النقاط الحالي فوراً'),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    try {
      if (!hasBonusPermission(interaction)) {
        return interaction.reply({
          embeds: [errorEmbed(t('bonus.stopNoPermission'))],
          ephemeral: true,
        });
      }

      stopBonus(interaction.guild.id);

      const embed = new EmbedBuilder()
        .setColor(COLOR_SUCCESS)
        .setTitle('Bonus Points Stopped')
        .setDescription('تم إيقاف مضاعف النقاط. النظام رجع إلى **x1**.')
        .setTimestamp();

      return interaction.reply({ embeds: [embed] });
    } catch (err) {
      console.error('[BonusPoints] /points-bonus-stop failed:', err);
      return interaction.reply({
        embeds: [errorEmbed(t('bonus.errorStop'))],
        ephemeral: true,
      }).catch(() => {});
    }
  },
};
