const { getReactionRole, isFeatureEnabled } = require('../utils/database');
const { checkStarboard } = require('../utils/starboard');
const { translateText, getLangFromFlag } = require('../utils/translate');
const { EmbedBuilder } = require('discord.js');
const { COLOR_PRIMARY } = require('../utils/config');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  name: 'messageReactionAdd',

  async execute(reaction, user, client) {
    try {
      if (user.bot) return;

      if (reaction.partial) {
        reaction = await reaction.fetch().catch(() => null);
        if (!reaction) return;
      }

      const targetLang = getLangFromFlag(reaction.emoji.name);
      if (targetLang && reaction.message.content) {
        translateText(reaction.message.content, targetLang)
          .then(({ translated, detectedSourceLang }) => {
            if (translated.trim().toLowerCase() === reaction.message.content.trim().toLowerCase()) return; // نفس اللغة أصلاً
            const embed = new EmbedBuilder()
              .setColor(COLOR_PRIMARY)
              .setDescription(translated)
              .setFooter({ text: `🌐 ${detectedSourceLang} → ${targetLang}` });
            if (reaction.message.guild) {
              applyGuildBranding(embed, reaction.message.guild.id, { fallbackColor: COLOR_PRIMARY, footer: `🌐 ${detectedSourceLang} → ${targetLang}` });
            }
            reaction.message.reply({ embeds: [embed], allowedMentions: { repliedUser: false } }).catch(() => {});
          })
          .catch(err => console.error('[AutoTranslate]', err.message));
      }

      checkStarboard(reaction, client).catch(err => console.error('[Starboard]', err));

      const emojiKey = reaction.emoji.id ? `<:${reaction.emoji.name}:${reaction.emoji.id}>` : reaction.emoji.name;
      if (reaction.message.guild && !isFeatureEnabled(reaction.message.guild.id, 'reaction_roles')) return;
      const mapping = getReactionRole(reaction.message.id, emojiKey);
      if (!mapping) return;

      const guild = reaction.message.guild;
      if (!guild) return;

      const member = await guild.members.fetch(user.id).catch(() => null);
      if (!member) return;

      const role = guild.roles.cache.get(mapping.role_id);
      if (!role) return console.warn(`⚠️ [ReactionRoles] الرتبة ${mapping.role_id} غير موجودة`);

      await member.roles.add(role, 'Reaction Role').catch(err => console.error('[ReactionRoles]', err.message));
    } catch (err) {
      console.error('[ReactionRoles:Add]', err);
    }
  },
};
