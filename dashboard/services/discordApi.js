const { request } = require('undici');
const env = require('../config/env');

const API_BASE = 'https://discord.com/api/v10';

async function discordFetch(pathUrl, { method = 'GET', token, botAuth = false, body, headers = {} } = {}) {
  const authHeader = botAuth
    ? `Bot ${env.DISCORD_BOT_TOKEN}`
    : token
      ? `Bearer ${token}`
      : null;

  const res = await request(`${API_BASE}${pathUrl}`, {
    method,
    headers: {
      ...(authHeader ? { Authorization: authHeader } : {}),
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.body.text();
  const json = text ? JSON.parse(text) : null;

  if (res.statusCode >= 400) {
    const err = new Error(`Discord API ${method} ${pathUrl} → ${res.statusCode}: ${JSON.stringify(json)}`);
    err.statusCode = res.statusCode;
    err.discordBody = json;
    throw err;
  }
  return json;
}

function getAuthorizeUrl(state) {
  const params = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    redirect_uri: env.OAUTH_REDIRECT_URI,
    response_type: 'code',
    scope: 'identify guilds',
    state,
    prompt: 'none',
  });
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

async function revokeToken(accessToken) {
  const params = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    client_secret: env.DISCORD_CLIENT_SECRET,
    token: accessToken,
    token_type_hint: 'access_token',
  });
  const res = await request(`${API_BASE}/oauth2/token/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    headersTimeout: 5000, bodyTimeout: 5000,
  });
  await res.body.dump?.();
  if (res.statusCode >= 400) { const e = new Error('OAuth2 token revoke failed'); e.statusCode = res.statusCode; throw e; }
}

async function exchangeCodeForToken(code) {
  const params = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    client_secret: env.DISCORD_CLIENT_SECRET,
    grant_type: 'authorization_code',
    code,
    redirect_uri: env.OAUTH_REDIRECT_URI,
  });

  const res = await request(`${API_BASE}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  const json = await res.body.json();
  if (res.statusCode >= 400) {
    const err = new Error(`OAuth2 token exchange failed: ${JSON.stringify(json)}`);
    err.statusCode = res.statusCode;
    throw err;
  }
  return json; // { access_token, refresh_token, expires_in, ... }
}

async function getMyUser(accessToken) {
  return discordFetch('/users/@me', { token: accessToken });
}

function getGuild(guildId) {
  return discordFetch(`/guilds/${guildId}?with_counts=true`, { botAuth: true });
}

function getGuildMember(guildId, userId) {
  return discordFetch(`/guilds/${guildId}/members/${userId}`, { botAuth: true });
}

function getGuildRoles(guildId) {
  return discordFetch(`/guilds/${guildId}/roles`, { botAuth: true });
}

function getGuildChannels(guildId) {
  return discordFetch(`/guilds/${guildId}/channels`, { botAuth: true });
}

function createGuildChannel(guildId, options) {
  return discordFetch(`/guilds/${guildId}/channels`, { method: 'POST', botAuth: true, body: options });
}

function getMyBotUser() {
  return discordFetch('/users/@me', { botAuth: true });
}

function addGuildMemberRole(guildId, userId, roleId) {
  return discordFetch(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, { method: 'PUT', botAuth: true });
}

function removeGuildMemberRole(guildId, userId, roleId) {
  return discordFetch(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, { method: 'DELETE', botAuth: true });
}

function getGuildBan(guildId, userId) {
  return discordFetch(`/guilds/${guildId}/bans/${userId}`, { botAuth: true });
}

function removeGuildBan(guildId, userId) {
  return discordFetch(`/guilds/${guildId}/bans/${userId}`, { method: 'DELETE', botAuth: true });
}

function listGuildEmojis(guildId) {
  return discordFetch(`/guilds/${guildId}/emojis`, { botAuth: true });
}

function createGuildEmoji(guildId, name, imageDataUri) {
  return discordFetch(`/guilds/${guildId}/emojis`, {
    method: 'POST', botAuth: true, body: { name, image: imageDataUri },
  });
}

function deleteGuildEmoji(guildId, emojiId) {
  return discordFetch(`/guilds/${guildId}/emojis/${emojiId}`, { method: 'DELETE', botAuth: true });
}

function listGuildStickers(guildId) {
  return discordFetch(`/guilds/${guildId}/stickers`, { botAuth: true });
}

function deleteGuildSticker(guildId, stickerId) {
  return discordFetch(`/guilds/${guildId}/stickers/${stickerId}`, { method: 'DELETE', botAuth: true });
}

function sendDM(userId, payload) {
  return (async () => {
    const dmChannel = await discordFetch('/users/@me/channels', { method: 'POST', botAuth: true, body: { recipient_id: userId } });
    return discordFetch(`/channels/${dmChannel.id}/messages`, { method: 'POST', botAuth: true, body: payload });
  })();
}

function listAutoModRules(guildId) {
  return discordFetch(`/guilds/${guildId}/auto-moderation/rules`, { botAuth: true });
}

function createAutoModRule(guildId, rule) {
  return discordFetch(`/guilds/${guildId}/auto-moderation/rules`, { method: 'POST', botAuth: true, body: rule });
}

function updateAutoModRule(guildId, ruleId, patch) {
  return discordFetch(`/guilds/${guildId}/auto-moderation/rules/${ruleId}`, { method: 'PATCH', botAuth: true, body: patch });
}

function deleteAutoModRule(guildId, ruleId) {
  return discordFetch(`/guilds/${guildId}/auto-moderation/rules/${ruleId}`, { method: 'DELETE', botAuth: true });
}

function sendChannelMessage(channelId, payload) {
  return discordFetch(`/channels/${channelId}/messages`, { method: 'POST', botAuth: true, body: payload });
}

function editChannelMessage(channelId, messageId, payload) {
  return discordFetch(`/channels/${channelId}/messages/${messageId}`, { method: 'PATCH', botAuth: true, body: payload });
}

/** كل السيرفرات اللي البوت عضو فيها فعلياً (Bot token) */
function listBotGuilds() {
  return discordFetch('/users/@me/guilds', { botAuth: true });
}

function listUserGuilds(accessToken) {
  return discordFetch('/users/@me/guilds', { token: accessToken });
}

async function listManageableSharedGuilds(userAccessToken) {
  const [botGuilds, userGuilds] = await Promise.all([
    listBotGuilds(),
    listUserGuilds(userAccessToken),
  ]);
  const botGuildIds = new Set(botGuilds.map(g => g.id));
  const MANAGE_GUILD = 0x20;
  return userGuilds.filter(g => botGuildIds.has(g.id) && (g.owner || (BigInt(g.permissions) & BigInt(MANAGE_GUILD)) === BigInt(MANAGE_GUILD)))
    .map(g => ({
      id: g.id,
      name: g.name,
      icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png` : null,
    }));
}

async function listManageableGuilds(userAccessToken) {
  const [botGuilds, userGuilds] = await Promise.all([listBotGuilds(), listUserGuilds(userAccessToken)]);
  const installed = new Set(botGuilds.map(g => g.id));
  const MANAGE_GUILD = 0x20n;
  return userGuilds
    .filter(g => g.owner || (BigInt(g.permissions) & MANAGE_GUILD) === MANAGE_GUILD)
    .map(g => ({
      id: g.id,
      name: g.name,
      icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png` : null,
      installed: installed.has(g.id),
    }));
}

function getBotInviteUrl(guildId = null) {
  const params = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    scope: 'bot applications.commands',
    permissions: '8',
  });
  if (guildId) {
    params.set('guild_id', guildId);
    params.set('disable_guild_select', 'true');
  }
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

module.exports = {
  getAuthorizeUrl, exchangeCodeForToken, revokeToken, getMyUser,
  getGuild, getGuildMember, getGuildRoles, getGuildChannels, addGuildMemberRole, removeGuildMemberRole, getGuildBan, removeGuildBan, sendDM,
  listGuildEmojis, createGuildEmoji, deleteGuildEmoji, listGuildStickers, deleteGuildSticker,
  listAutoModRules, createAutoModRule, updateAutoModRule, deleteAutoModRule,
  sendChannelMessage, editChannelMessage, discordFetchRaw: discordFetch,
  listBotGuilds, listUserGuilds, listManageableSharedGuilds, listManageableGuilds, getBotInviteUrl,
  createGuildChannel, getMyBotUser,
};
