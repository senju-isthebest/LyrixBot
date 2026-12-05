const { voiceUsers } = require('../utils/voiceTracker');
const { getUser }    = require('../utils/database');
const { hasAllowedRole } = require('../utils/checkAdminUser');
const { handleJoinToCreate } = require('../utils/joinToCreate');
const { fireTrigger } = require('../utils/automationEngine');

module.exports = {
  name: 'voiceStateUpdate',
  execute(oldState, newState) {
    const member = newState.member || oldState.member;
    if (!member || member.user.bot) return;

    handleJoinToCreate(oldState, newState).catch(err => console.error('[JoinToCreate]', err.message));

    const userId  = member.id;
    const guildId = member.guild.id;

    const joined   = !oldState.channel &&  newState.channel;
    const left     =  oldState.channel && !newState.channel;
    const switched =  oldState.channel &&  newState.channel && oldState.channelId !== newState.channelId;

    if (left || switched) fireTrigger(member.guild, member, 'voice_leave', { channelId: oldState.channelId });
    if (joined || switched) fireTrigger(member.guild, member, 'voice_join', { channelId: newState.channelId });

    if (joined || switched) {
      if (!hasAllowedRole(member)) return;
      getUser(userId, guildId); // تأكد إن العضو مسجل
      voiceUsers.set(userId, { guildId });
    }

    if (left) {
      voiceUsers.delete(userId);
    }
  }
};
