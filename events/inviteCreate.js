const { upsertInvite } = require('../utils/database');

module.exports = {
  name: 'inviteCreate',

  async execute(invite, client) {
    try {
      if (!client.inviteCache) client.inviteCache = new Map();
      if (!client.inviteCache.has(invite.guild.id)) client.inviteCache.set(invite.guild.id, new Map());
      client.inviteCache.get(invite.guild.id).set(invite.code, invite.uses || 0);
      upsertInvite(invite.code, invite.guild.id, invite.inviter?.id || null, invite.uses || 0);
    } catch (err) {
      console.error('[InviteTracker:inviteCreate]', err.message);
    }
  },
};
