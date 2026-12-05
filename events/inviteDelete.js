const { deleteInvite } = require('../utils/database');

module.exports = {
  name: 'inviteDelete',

  async execute(invite, client) {
    try {
      client.inviteCache?.get(invite.guild.id)?.delete(invite.code);
      deleteInvite(invite.code);
    } catch (err) {
      console.error('[InviteTracker:inviteDelete]', err.message);
    }
  },
};
