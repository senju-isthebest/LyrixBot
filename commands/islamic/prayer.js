const { SlashCommandBuilder }              = require('discord.js');
const { botT } = require('../../utils/botI18n');
const { getPrayerTimes, buildPrayerEmbed, prayerDB } = require('../../utils/islamic/prayerManager');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('prayer')
    .setDescription('🕌 عرض مواقيت الصلاة لأي مدينة')
    .addStringOption(o => o.setName('country').setDescription('اسم الدولة (English)').setRequired(true))
    .addStringOption(o => o.setName('city').setDescription('اسم المدينة (English)').setRequired(true)),

  async execute(interaction, client) {
    const t = (key, vars) => botT(interaction, key, vars);
    await interaction.deferReply();
    const country     = interaction.options.getString('country');
    const city        = interaction.options.getString('city');
    const countryData = prayerDB[country];
    if (!countryData) return interaction.editReply({ content: t('islamic.countryNotFound', { country }) });

    const cityData = countryData.cities.find(c => c.city.toLowerCase() === city.toLowerCase());
    if (!cityData) {
      const available = countryData.cities.map(c => c.city).join(', ');
      return interaction.editReply({ content: t('islamic.cityNotFound', { city, available }) });
    }

    const times = getPrayerTimes(cityData.latitude, cityData.longitude, cityData.timezone);
    const embed = buildPrayerEmbed(client, times, cityData.city_ar, countryData.flag, interaction.guild?.id);
    await interaction.editReply({ embeds: [embed] });
  },
};
