const { getReactionRole } = require('../utils/database');
const { checkStarboard } = require('../utils/starboard');

module.exports = {
  name: 'messageReactionRemove',

  async execute(reaction, user, client) {
    try {
      if (user.bot) return;

      if (reaction.partial) {
        reaction = await reaction.fetch().catch(() => null);
        if (!reaction) return;
      }

      checkStarboard(reaction, client).catch(err => console.error('[Starboard]', err));

      const emojiKey = reaction.emoji.id ? `<:${reaction.emoji.name}:${reaction.emoji.id}>` : reaction.emoji.name;
      const mapping = getReactionRole(reaction.message.id, emojiKey);
      if (!mapping) return;

      const guild = reaction.message.guild;
      if (!guild) return;

      const member = await guild.members.fetch(user.id).catch(() => null);
      if (!member) return;

      const role = guild.roles.cache.get(mapping.role_id);
      if (!role) return;

      await member.roles.remove(role, 'Reaction Role removed').catch(err => console.error('[ReactionRoles]', err.message));
    } catch (err) {
      console.error('[ReactionRoles:Remove]', err);
    }
  },
};
