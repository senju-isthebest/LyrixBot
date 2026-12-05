const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  entersState,
  NoSubscriberBehavior,
  StreamType,
} = require('@discordjs/voice');
const { PermissionsBitField } = require('discord.js');

async function joinAndPlay(client, channelId, guild, streamUrl, forceReconnect = false) {
  try {
    const channel = guild.channels.cache.get(channelId);
    if (!channel) return null;

    const perms = channel.permissionsFor(guild.members.me);
    if (!perms?.has([PermissionsBitField.Flags.Connect, PermissionsBitField.Flags.Speak])) return 'cantConnect';

    // If already connected, just swap the stream
    const existingConn = client.Radio.get(guild.id);
    if (existingConn && !forceReconnect && existingConn.player) {
      try {
        const res = createAudioResource(streamUrl, { inputType: StreamType.Arbitrary });
        existingConn.player.play(res);
        return existingConn;
      } catch (_) {}
    }

    // Destroy old connection
    if (existingConn) { try { existingConn.destroy(); } catch (_) {} client.Radio.delete(guild.id); }

    const connection = joinVoiceChannel({
      channelId, guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true,
    });

    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
    } catch (_) { connection.destroy(); return 'cantConnect'; }

    const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
    const resource = createAudioResource(streamUrl, { inputType: StreamType.Arbitrary });
    player.play(resource);
    connection.subscribe(player);

    // Auto-reconnect on idle/error
    const reconnect = async () => {
      try {
        const data = client.islamicDB.get(`${guild.id}_radio`);
        if (!data?.enabled || !data?.url) return;
        const newRes = createAudioResource(data.url, { inputType: StreamType.Arbitrary });
        player.play(newRes);
      } catch (_) {}
    };
    player.on(AudioPlayerStatus.Idle, () => setTimeout(reconnect, 2000));
    player.on('error', () => setTimeout(reconnect, 3000));

    // Disconnect handling
    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch (_) {
        try { connection.destroy(); } catch (__) {}
        client.Radio.delete(guild.id);
        setTimeout(async () => {
          try {
            const data = client.islamicDB.get(`${guild.id}_radio`);
            if (!data?.enabled || !data?.channelId) return;
            const conn = await joinAndPlay(client, data.channelId, guild, data.url);
            if (conn && conn !== 'cantConnect') client.Radio.set(guild.id, conn);
          } catch (__) {}
        }, 10_000);
      }
    });

    connection.player = player;
    return connection;
  } catch (err) {
    console.log(`[joinAndPlay] ${guild.name}:`, err.message);
    return null;
  }
}

module.exports = joinAndPlay;
