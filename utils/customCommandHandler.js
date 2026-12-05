'use strict';

const { EmbedBuilder } = require('discord.js');
const { getModSettings, getCustomCommandByTrigger, incrementCustomCommandUses } = require('./database');
const { applyGuildBranding } = require('./guildBranding');
const { COLOR_PRIMARY } = require('./config');

const { TEXT_COMMAND_NAMES } = require('./textCommandHandler');
const RESERVED_TRIGGER_WORDS = new Set(TEXT_COMMAND_NAMES.map((n) => n.toLowerCase()));

function formatVars(template, vars) {
  return String(template || '').replace(/\{(\w+)\}/g, (match, key) => (key in vars ? vars[key] : match));
}

function isColorHex(value) {
  return /^[0-9a-fA-F]{6}$/.test(String(value || ''));
}

async function maybeHandleCustomCommand(message) {
  if (!message.guild || message.author.bot) return false;

  const modSettings = getModSettings(message.guild.id);
  if (!modSettings.textCommandsEnabled) return false;

  const prefix = modSettings.textCommandPrefix || '!';
  if (!message.content.startsWith(prefix)) return false;

  const afterPrefix = message.content.slice(prefix.length).trim().split(/\s+/);
  const trigger = afterPrefix.shift()?.toLowerCase();
  if (!trigger || RESERVED_TRIGGER_WORDS.has(trigger)) return false; // أسماء الإشراف المدمجة لها الأولوية دائماً

  const cmd = getCustomCommandByTrigger(message.guild.id, trigger);
  if (!cmd || !cmd.enabled) return false;

  if (cmd.allowed_channel_ids.length > 0 && !cmd.allowed_channel_ids.includes(message.channel.id)) return false;
  if (
    cmd.allowed_role_ids.length > 0
    && !message.member.roles.cache.some((r) => cmd.allowed_role_ids.includes(r.id))
    && !message.member.permissions.has('Administrator')
  ) return false;

  const vars = {
    user: `${message.author}`,
    username: message.author.username,
    server: message.guild.name,
    channel: `${message.channel}`,
  };

  incrementCustomCommandUses(cmd.id);

  try {
    if (cmd.response_type === 'embed') {
      const embed = new EmbedBuilder().setColor(`#${isColorHex(cmd.embed_color) ? cmd.embed_color : '5865F2'}`);
      if (cmd.embed_title) embed.setTitle(formatVars(cmd.embed_title, vars).slice(0, 256));
      if (cmd.embed_description) embed.setDescription(formatVars(cmd.embed_description, vars).slice(0, 4000));
      applyGuildBranding(embed, message.guild.id, { fallbackColor: COLOR_PRIMARY });
      await message.reply({ embeds: [embed], allowedMentions: { repliedUser: false } });
    } else {
      const content = formatVars(cmd.response_text, vars).slice(0, 2000);
      if (content) await message.reply({ content, allowedMentions: { repliedUser: false } });
    }
  } catch (err) {
    console.error(`[CustomCommand:${trigger}]`, err.message);
  }

  return true;
}

module.exports = { maybeHandleCustomCommand, RESERVED_TRIGGER_WORDS };
