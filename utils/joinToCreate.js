const { ChannelType, PermissionFlagsBits } = require('discord.js');
const {
  getJoinToCreateSettings, addTempVoiceChannel, isTempVoiceChannel, removeTempVoiceChannel,
} = require('./database');

async function handleJoinToCreate(oldState, newState) {
  const guild = newState.guild || oldState.guild;
  const settings = getJoinToCreateSettings(guild.id);
  if (!settings.enabled || !settings.trigger_channel_id) return;

  if (newState.channelId === settings.trigger_channel_id) {
    try {
      const name = (settings.name_template || '🎧 روم {username}').replace('{username}', newState.member.user.username);
      const newChannel = await guild.channels.create({
        name: name.slice(0, 90),
        type: ChannelType.GuildVoice,
        parent: settings.category_id || undefined,
        userLimit: settings.user_limit || 0,
        permissionOverwrites: [
          { id: newState.member.id, allow: [PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers] },
        ],
      });

      addTempVoiceChannel(newChannel.id, guild.id, newState.member.id);
      await newState.member.voice.setChannel(newChannel).catch(() => {});
    } catch (err) {
      console.error('[JoinToCreate]', err.message);
    }
  }

  if (oldState.channelId && oldState.channelId !== newState.channelId) {
    if (isTempVoiceChannel(oldState.channelId)) {
      const oldChannel = oldState.channel;
      if (oldChannel && oldChannel.members.size === 0) {
        removeTempVoiceChannel(oldChannel.id);
        await oldChannel.delete('Join to Create: الروم صار فاضي').catch(() => {});
      }
    }
  }
}

module.exports = { handleJoinToCreate };
