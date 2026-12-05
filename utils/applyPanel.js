const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { Panel } = require('./applyConfig');
const applyTypes = require('./applyTypes');
const { applyGuildBranding } = require('./guildBranding');

const FOOTER_TEXT = process.env.FOOTER_TEXT || '✨ Lyrix Bot';
const FOOTER_ICON = process.env.FOOTER_ICON || null;

function buildApplyPanel(isOpen = true, guildId = null) {
  const footer = { text: FOOTER_TEXT, ...(FOOTER_ICON ? { iconURL: FOOTER_ICON } : {}) };

  const embed = new EmbedBuilder()
    .setTitle(`📋 ${Panel.title}`)
    .setDescription(
      isOpen
        ? `**${Panel.description}**`
        : `**${Panel.description}**\n\n🔒 **التقديم مغلق حالياً — راقب هذه القناة لمعرفة موعد الفتح القادم.**`
    )
    .setImage(Panel.image || null)
    .setColor(isOpen ? Panel.color : 0x2b2d31)
    .setFooter(footer)
    .setTimestamp();

  if (guildId) {
    applyGuildBranding(embed, guildId, { fallbackColor: isOpen ? Panel.color : 0x2b2d31, footer: FOOTER_TEXT });
  }

  const types = guildId ? applyTypes.getApplicableTypes(guildId) : Object.fromEntries(Object.entries(require('./applyConfig').Types).map(([k, t]) => [k, { buttonLabel: t.buttonLabel }]));
  const buttons = Object.entries(types).slice(0, 10).map(([key, type]) =>
    new ButtonBuilder()
      .setCustomId(`apply_button_${key}`)
      .setLabel(String(type.buttonLabel).slice(0, 80))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!isOpen),
  );
  const components = [];
  for (let i = 0; i < buttons.length; i += 5) components.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + 5)));

  return { embeds: [embed], components };
}

module.exports = { buildApplyPanel };
