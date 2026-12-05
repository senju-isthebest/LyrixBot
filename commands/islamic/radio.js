const { SlashCommandBuilder } = require('discord.js');
const { botT } = require('../../utils/botI18n');
const { buildRadioEmbed }     = require('../../utils/islamic/radioEmbed');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('radio')
    .setDescription('📻 فتح لوحة تحكم راديو القرآن الكريم'),

  async execute(interaction, client) {
    const t = (key, vars) => botT(interaction, key, vars);
    const data = client.islamicDB.get(`${interaction.guildId}_radio`) || {};
    if (!data.channelId) {
      return interaction.reply({ content: t('islamic.radioNotSetup'), ephemeral: true });
    }
    const panel = buildRadioEmbed(client, data);
    const msg   = await interaction.reply({ ...panel, fetchReply: true });
    // Save panel message ref for future updates
    client.islamicDB.set(`${interaction.guildId}_radio`, { ...data, panelChannelId: interaction.channelId, panelMessageId: msg.id });
  },
};
