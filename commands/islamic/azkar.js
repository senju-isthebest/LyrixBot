const { SlashCommandBuilder }              = require('discord.js');
const { buildAzkarEmbed, getNextZekr }     = require('../../utils/islamic/azkarManager');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('azkar')
    .setDescription('🤲 عرض ذكر أو دعاء عشوائي')
    .addStringOption(o => o.setName('category').setDescription('اختر الفئة').setRequired(false)
      .addChoices(
        { name: 'الكل',              value: 'all' },
        { name: '🌅 أذكار الصباح',   value: 'أذكار الصباح' },
        { name: '🌆 أذكار المساء',   value: 'أذكار المساء' },
        { name: '🌙 أذكار النوم',    value: 'أذكار النوم' },
        { name: '☀️ أذكار الاستيقاظ', value: 'أذكار الاستيقاظ من النوم' },
        { name: '🕌 أذكار بعد الصلاة', value: 'الأذكار بعد السلام من الصلاة' },
        { name: '🙏 الاستغفار',       value: 'الاستغفار و التوبة' },
        { name: '💚 دعاء الهم والحزن', value: 'دعاء الهم والحزن' },
        { name: '✈️ دعاء السفر',       value: 'دعاء السفر' },
        { name: '🍽️ دعاء الطعام',      value: 'الدعاء قبل الطعام' },
      )),

  async execute(interaction, client) {
    const category = interaction.options.getString('category') || 'all';
    const zekr     = getNextZekr(interaction.guildId + interaction.user.id, category);
    if (!zekr) return interaction.reply({ content: '❌ لا توجد أذكار في هذه الفئة.', ephemeral: true });
    await interaction.reply({ embeds: [buildAzkarEmbed(client, zekr, interaction.guildId)] });
  },
};
