const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getDmPreference, setDmPreference } = require('../utils/dmSettings');
const { getUserBotLanguage, setUserBotLanguage } = require('../utils/database');
const { LANGUAGES } = require('../utils/languages');
const { botT } = require('../utils/botI18n');
const { COLOR_SUCCESS, COLOR_PRIMARY } = require('../utils/config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('settings')
    .setDescription('⚙️ إعداداتك الشخصية مع البوت')
    .addSubcommand(sc =>
      sc.setName('dm').setDescription('تفعيل/تعطيل رسائل الخاص من البوت (نتائج التقديم، الترقية، إلخ)')
        .addStringOption(o =>
          o.setName('state').setDescription('الحالة').setRequired(true)
            .addChoices(
              { name: 'تفعيل', value: 'on' },
              { name: 'تعطيل', value: 'off' },
            ),
        ),
    )
    .addSubcommand(sc =>
      sc.setName('language').setDescription('🌐 لغة ردود البوت لك في هذا السيرفر')
        .addStringOption(o =>
          o.setName('language').setDescription('اللغة').setRequired(true)
            .addChoices(
              { name: 'Server default', value: 'default' },
              ...LANGUAGES.map(l => ({ name: l.native, value: l.code })),
            ),
        ),
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'dm') {
      const state = interaction.options.getString('state');
      const enabled = state === 'on';
      setDmPreference(interaction.user.id, interaction.guildId, enabled);

      const embed = new EmbedBuilder()
        .setColor(enabled ? COLOR_SUCCESS : COLOR_PRIMARY)
        .setDescription(botT(interaction, enabled ? 'settings.dmOn' : 'settings.dmOff'));
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'language') {
      const choice = interaction.options.getString('language');
      const code = choice === 'default' ? null : (LANGUAGES.some(l => l.code === choice) ? choice : null);
      setUserBotLanguage(interaction.user.id, interaction.guildId, code);
      const native = LANGUAGES.find(l => l.code === code)?.native;
      const embed = new EmbedBuilder().setColor(COLOR_SUCCESS)
        .setDescription(code ? botT(interaction, 'settings.languageSet', { language: native }) : botT(interaction, 'settings.languageReset'));
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },
};
