const { EmbedBuilder } = require('discord.js');
const { botT } = require('./botI18n');
const { getPanelButton, getPanel } = require('./database');
const { COLOR_SUCCESS, COLOR_ERROR } = require('./config');
const { applyGuildBranding } = require('./guildBranding');

async function handlePanelButton(interaction) {
  const buttonId = parseInt(interaction.customId.replace('panelbtn_', ''), 10);
  const button = getPanelButton(buttonId);
  if (!button) {
    return interaction.reply({ content: botT(interaction, 'panel.invalidButton'), ephemeral: true });
  }

  const panel = getPanel(button.panel_id);
  if (!panel || panel.guild_id !== interaction.guildId) {
    console.warn(`[Panel] زر panelbtn_${buttonId} يخص سيرفراً آخر (${panel?.guild_id ?? 'لوحة محذوفة'}) وضُغط بسيرفر ${interaction.guildId} — رُفض.`);
    return interaction.reply({ content: botT(interaction, 'panel.invalidButton'), ephemeral: true });
  }

  const member = interaction.member;

  switch (button.action_type) {
    case 'add_role': {
      const role = interaction.guild.roles.cache.get(button.action_value);
      if (!role) return interaction.reply({ content: botT(interaction, 'panel.roleGone'), ephemeral: true });
      if (member.roles.cache.has(role.id)) {
        return interaction.reply({ content: botT(interaction, 'panel.alreadyHave', { role: role.name }), ephemeral: true });
      }
      await member.roles.add(role).catch(() => null);
      return interaction.reply({ content: botT(interaction, 'panel.given', { role: role.name }), ephemeral: true });
    }

    case 'remove_role': {
      const role = interaction.guild.roles.cache.get(button.action_value);
      if (!role) return interaction.reply({ content: botT(interaction, 'panel.roleGone'), ephemeral: true });
      if (!member.roles.cache.has(role.id)) {
        return interaction.reply({ content: botT(interaction, 'panel.dontHave', { role: role.name }), ephemeral: true });
      }
      await member.roles.remove(role).catch(() => null);
      return interaction.reply({ content: botT(interaction, 'panel.removedFromYou', { role: role.name }), ephemeral: true });
    }

    case 'toggle_role': {
      const role = interaction.guild.roles.cache.get(button.action_value);
      if (!role) return interaction.reply({ content: botT(interaction, 'panel.roleGone'), ephemeral: true });
      if (member.roles.cache.has(role.id)) {
        await member.roles.remove(role).catch(() => null);
        return interaction.reply({ content: botT(interaction, 'panel.toggleRemoved', { role: role.name }), ephemeral: true });
      }
      await member.roles.add(role).catch(() => null);
      return interaction.reply({ content: botT(interaction, 'panel.toggleGiven', { role: role.name }), ephemeral: true });
    }

    case 'open_ticket': {
      const { openTicket } = require('./ticketHandler');
      return openTicket(interaction);
    }

    case 'send_message': {
      const embed = new EmbedBuilder().setColor(COLOR_SUCCESS).setDescription(button.action_value || 'تم!');
      applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_SUCCESS });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    default:
      return interaction.reply({ content: botT(interaction, 'panel.unknownAction'), ephemeral: true });
  }
}

module.exports = { handlePanelButton };
