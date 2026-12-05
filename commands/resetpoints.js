const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ButtonBuilder, ButtonStyle, ActionRowBuilder } = require('discord.js');
const { resetUser }          = require('../utils/database');
const { COLOR_SUCCESS, COLOR_ERROR } = require('../utils/config');
const { checkAllowedAdmin }  = require('../utils/checkAdminUser');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('resetpoints')
    .setDescription('إعادة تعيين نقاط اداري بالكامل')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption(o => o.setName('user').setDescription('الاداري').setRequired(true)),

  async execute(interaction) {
    if (!await checkAllowedAdmin(interaction)) return;

    const target = interaction.options.getUser('user');
    if (target.bot) return interaction.reply({ content: '❌ البوتات ما عندها نقاط.', ephemeral: true });

    const confirm = new ButtonBuilder()
      .setCustomId('confirm_reset').setLabel('نعم، امسح').setStyle(ButtonStyle.Danger);
    const cancel = new ButtonBuilder()
      .setCustomId('cancel_reset').setLabel('إلغاء').setStyle(ButtonStyle.Secondary);
    const row = new ActionRowBuilder().addComponents(confirm, cancel);

    const reply = await interaction.reply({
      content: `⚠️ هل أنت متأكد إنك تبي تمسح **كل** نقاط وإحصائيات <@${target.id}>؟`,
      components: [row],
      ephemeral: true,
    });

    try {
      const btn = await reply.awaitMessageComponent({ time: 30_000 });
      if (btn.customId === 'confirm_reset') {
        resetUser(target.id, interaction.guild.id, interaction.user.id);
        const embed = new EmbedBuilder()
          .setColor(COLOR_SUCCESS)
          .setDescription(`✅ تم مسح جميع نقاط وإحصائيات <@${target.id}>`);
        await btn.update({ content: '', embeds: [embed], components: [] });
      } else {
        await btn.update({ content: '❌ تم إلغاء العملية.', components: [] });
      }
    } catch {
      await interaction.editReply({ content: '⏱️ انتهى الوقت. تم إلغاء العملية.', components: [] });
    }
  }
};
