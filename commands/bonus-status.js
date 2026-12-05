const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { COLOR_GOLD, COLOR_SUCCESS } = require('../utils/config');
const { getStatus } = require('../utils/bonusManager');
const { discordTimestamp } = require('../utils/timeParser');
const { hasBonusPermission, errorEmbed } = require('./bonus');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('points-bonus-status')
    .setDescription('عرض حالة مضاعف النقاط الحالي'),

  async execute(interaction) {
    try {
      if (!hasBonusPermission(interaction)) {
        return interaction.reply({
          embeds: [errorEmbed('❌ ما عندك صلاحية لعرض حالة مضاعف النقاط.')],
          ephemeral: true,
        });
      }

      const bonus = getStatus(interaction.guild.id);

      if (!bonus) {
        const embed = new EmbedBuilder()
          .setColor(COLOR_GOLD)
          .setTitle('Bonus Points Status')
          .setDescription('الحالة: **غير مفعل**\nالمضاعف الحالي: **x1**')
          .setTimestamp();

        return interaction.reply({ embeds: [embed], ephemeral: true });
      }

      const admin = await interaction.client.users.fetch(bonus.activatedById).catch(() => null);
      const adminLabel = admin ? `${admin.tag} (${admin.id})` : bonus.activatedById;

      const embed = new EmbedBuilder()
        .setColor(COLOR_SUCCESS)
        .setTitle('Bonus Points Status')
        .setDescription('الحالة: **مفعل**')
        .addFields(
          { name: 'المضاعف الحالي', value: `**x${bonus.multiplier}**`, inline: true },
          { name: 'فعله', value: adminLabel, inline: true },
          { name: 'البداية', value: `${discordTimestamp(bonus.startTimestamp, 'F')}\n${discordTimestamp(bonus.startTimestamp, 'R')}`, inline: true },
          { name: 'النهاية', value: `${discordTimestamp(bonus.endTimestamp, 'F')}\n${discordTimestamp(bonus.endTimestamp, 'R')}`, inline: true },
        )
        .setFooter({ text: 'Lyrix Staff System' })
        .setTimestamp();

      return interaction.reply({ embeds: [embed], ephemeral: true });
    } catch (err) {
      console.error('[BonusPoints] /points-bonus-status failed:', err);
      return interaction.reply({
        embeds: [errorEmbed('❌ صار خطأ أثناء عرض حالة مضاعف النقاط.')],
        ephemeral: true,
      }).catch(() => {});
    }
  },
};
