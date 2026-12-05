const { fetch } = require('undici');
const { EmbedBuilder } = require('discord.js');
const { getAllStreamWatchers, setStreamWatcherLiveState, isFeatureEnabled, recordStreamWatcherCheck } = require('./database');
const { COLOR_PURPLE } = require('./config');
const { getConfig } = require('./configResolver');
const { applyGuildBranding } = require('./guildBranding');

let cachedToken = null;
let tokenExpiresAt = 0;

async function getTwitchAppToken(clientId, clientSecret) {
  if (cachedToken && Date.now() < tokenExpiresAt) return cachedToken;

  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'client_credentials',
    }),
  });
  if (!res.ok) throw new Error(`Twitch auth failed: ${res.status}`);

  const data = await res.json();
  cachedToken = data.access_token;
  tokenExpiresAt = Date.now() + (data.expires_in - 60) * 1000; // نجدد قبل الانتهاء بدقيقة
  return cachedToken;
}

async function fetchLiveStatus(usernames, clientId, clientSecret) {
  if (usernames.length === 0) return new Map();

  const token = await getTwitchAppToken(clientId, clientSecret);
  const params = usernames.map(u => `user_login=${encodeURIComponent(u)}`).join('&');

  const res = await fetch(`https://api.twitch.tv/helix/streams?${params}`, {
    headers: { 'Client-Id': clientId, Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Twitch API failed: ${res.status}`);

  const data = await res.json();
  const map = new Map();
  for (const stream of data.data) {
    map.set(stream.user_login.toLowerCase(), stream);
  }
  return map;
}

function formatMessage(template, streamer, url) {
  return (template || '🔴 {streamer} بث الحين! {url}')
    .replace('{streamer}', streamer)
    .replace('{url}', url);
}

function applyWatcherTransition(client, watcher, stream) {
  const isCurrentlyLive = !!stream;
  const wasLive = !!watcher.is_live;
  if (!client) return;

  if (isCurrentlyLive && !wasLive) {
    setStreamWatcherLiveState(watcher.id, true, stream.id);

    const guild = client.guilds.cache.get(watcher.guild_id);
    const channel = guild?.channels.cache.get(watcher.announce_channel_id);
    if (channel) {
      const url = `https://twitch.tv/${watcher.channel_handle}`;
      const embed = new EmbedBuilder()
        .setColor(COLOR_PURPLE)
        .setTitle(stream.title || 'بث مباشر الحين!')
        .setURL(url)
        .setAuthor({ name: `${watcher.channel_handle} على Twitch` })
        .setImage(stream.thumbnail_url?.replace('{width}', '640').replace('{height}', '360') || null)
        .addFields({ name: 'اللعبة/التصنيف', value: stream.game_name || 'غير محدد' })
        .setTimestamp();

      applyGuildBranding(embed, watcher.guild_id, { fallbackColor: COLOR_PURPLE });

      const content = watcher.role_id ? `<@&${watcher.role_id}>` : undefined;
      channel.send({ content, embeds: [embed] }).catch(() => {});
    }
  } else if (!isCurrentlyLive && wasLive) {
    setStreamWatcherLiveState(watcher.id, false, watcher.last_live_id);
  }
}

async function checkSingleStreamWatcher(client, watcher) {
  const clientId = getConfig(watcher.guild_id, 'TWITCH_CLIENT_ID');
  const clientSecret = getConfig(watcher.guild_id, 'TWITCH_CLIENT_SECRET');
  if (!clientId || !clientSecret) {
    const error = 'Twitch غير مضبوط لهذا السيرفر (TWITCH_CLIENT_ID/SECRET ناقصة)';
    recordStreamWatcherCheck(watcher.id, { success: false, error });
    return { success: false, error };
  }

  let liveMap;
  try {
    liveMap = await fetchLiveStatus([watcher.channel_handle.toLowerCase()], clientId, clientSecret);
  } catch (err) {
    recordStreamWatcherCheck(watcher.id, { success: false, error: err.message });
    return { success: false, error: err.message };
  }

  const stream = liveMap.get(watcher.channel_handle.toLowerCase());
  applyWatcherTransition(client, watcher, stream);
  recordStreamWatcherCheck(watcher.id, { success: true });
  return { success: true };
}

async function checkTwitchStreams(client) {
  const watchers = getAllStreamWatchers().filter(w => w.platform === 'twitch');
  if (watchers.length === 0) return;

  const clientId = getConfig(watchers[0].guild_id, 'TWITCH_CLIENT_ID');
  const clientSecret = getConfig(watchers[0].guild_id, 'TWITCH_CLIENT_SECRET');
  if (!clientId || !clientSecret) return;

  const usernames = [...new Set(watchers.map(w => w.channel_handle.toLowerCase()))];

  let liveMap;
  try {
    liveMap = await fetchLiveStatus(usernames, clientId, clientSecret);
  } catch (err) {
    console.error('[StreamWatcher:twitch]', err.message);
    for (const watcher of watchers) {
      recordStreamWatcherCheck(watcher.id, { success: false, error: err.message });
    }
    return;
  }

  for (const watcher of watchers) {
    if (!isFeatureEnabled(watcher.guild_id, 'stream_watcher')) continue;
    const stream = liveMap.get(watcher.channel_handle.toLowerCase());
    applyWatcherTransition(client, watcher, stream);
    recordStreamWatcherCheck(watcher.id, { success: true });
  }
}

module.exports = { checkTwitchStreams, checkSingleStreamWatcher };
