const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const axios = require('axios');
const { applyGuildBranding } = require('../../utils/guildBranding');

const FOOTER_TEXT = process.env.FOOTER_TEXT || '✨ Lyrix Bot';

module.exports = {
  data: new SlashCommandBuilder()
    .setName('quran')
    .setDescription('📖 عرض آية قرآنية مع تفسيرها')
    .addIntegerOption(o => o.setName('surah').setDescription('رقم السورة 1-114').setMinValue(1).setMaxValue(114).setRequired(false))
    .addIntegerOption(o => o.setName('ayah').setDescription('رقم الآية').setMinValue(1).setRequired(false)),

  async execute(interaction, client) {
    await interaction.deferReply();
    try {
      let surah = interaction.options.getInteger('surah') || Math.floor(Math.random() * 114) + 1;
      let ayah  = interaction.options.getInteger('ayah');

      const surahRes = await axios.get(`https://api.alquran.cloud/v1/surah/${surah}`).catch(() => null);
      if (!surahRes?.data?.data) return interaction.editReply({ content: '❌ تعذّر جلب بيانات السورة.' });

      const surahData  = surahRes.data.data;
      const totalAyahs = surahData.numberOfAyahs;
      if (!ayah) ayah  = Math.floor(Math.random() * totalAyahs) + 1;
      if (ayah > totalAyahs) ayah = totalAyahs;

      const [arabicRes, transRes] = await Promise.all([
        axios.get(`https://api.alquran.cloud/v1/ayah/${surah}:${ayah}/quran-uthmani`).catch(() => null),
        axios.get(`https://api.alquran.cloud/v1/ayah/${surah}:${ayah}/en.asad`).catch(() => null),
      ]);

      const arabic = arabicRes?.data?.data?.text;
      if (!arabic) return interaction.editReply({ content: '❌ تعذّر جلب الآية.' });

      const embed = new EmbedBuilder()
        .setColor(0x2C3E50)
        .setTitle(`📖 سورة ${surahData.name} — الآية ${ayah}`)
        .setDescription(
          `\`\`\`\n${arabic}\n\`\`\`` +
          (transRes?.data?.data?.text ? `\n> *${transRes.data.data.text}*` : '')
        )
        .addFields(
          { name: '📚 السورة', value: `\`${surahData.name}\` (${surahData.englishName})`, inline: true },
          { name: '🔢 الآية',  value: `\`${ayah} / ${totalAyahs}\``,                       inline: true },
          { name: '📍 النوع',  value: surahData.revelationType === 'Meccan' ? '🕌 مكية' : '🕌 مدنية', inline: true },
        )
        .setFooter({ text: FOOTER_TEXT })
        .setTimestamp();

      applyGuildBranding(embed, interaction.guild.id, { fallbackColor: 0x2C3E50, footer: FOOTER_TEXT });

      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      console.log('[Quran]', err.message);
      await interaction.editReply({ content: '❌ حدث خطأ.' });
    }
  },
};
