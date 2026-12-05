const { SlashCommandBuilder } = require('discord.js');
const { getRedeemCode, redeemCode, addPoints } = require('../utils/database');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('redeem')
    .setDescription('🎁 استرداد كود نقاط')
    .addStringOption(o => o.setName('code').setDescription('الكود').setRequired(true)),

  async execute(interaction) {
    const code = interaction.options.getString('code').trim();
    const codeData = getRedeemCode(interaction.guild.id, code);

    if (!codeData) return interaction.reply({ content: '❌ هذا الكود غير صحيح.', ephemeral: true });
    if (codeData.expires_at && new Date(codeData.expires_at) < new Date()) {
      return interaction.reply({ content: '❌ هذا الكود منتهي الصلاحية.', ephemeral: true });
    }

    const result = redeemCode(codeData.id, interaction.user.id);
    if (!result.ok) {
      const msg = result.reason === 'already_used' ? '❌ سبق واستخدمت هذا الكود.' : '❌ هذا الكود وصل للحد الأقصى من الاستخدامات.';
      return interaction.reply({ content: msg, ephemeral: true });
    }

    addPoints(interaction.user.id, interaction.guild.id, codeData.points, `استرداد كود: ${code}`);
    return interaction.reply({ content: `🎁 مبروك! حصلت على **${codeData.points}** نقطة من الكود \`${code}\`.`, ephemeral: true });
  },
};
