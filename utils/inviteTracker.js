const { upsertInvite, deleteInvite, recordInviteJoin, getModSettings } = require('./database');

/** يبني/يحدّث كاش الدعوات لسيرفر واحد */
async function cacheGuildInvites(client, guild) {
  try {
    const invites = await guild.invites.fetch().catch(() => null);
    if (!invites) return;

    if (!client.inviteCache) client.inviteCache = new Map();
    const guildMap = new Map();

    for (const invite of invites.values()) {
      guildMap.set(invite.code, invite.uses || 0);
      upsertInvite(invite.code, guild.id, invite.inviter?.id || null, invite.uses || 0);
    }

    client.inviteCache.set(guild.id, guildMap);
  } catch (err) {
    console.error(`[InviteTracker] Failed to cache invites for ${guild.id}:`, err.message);
  }
}

async function cacheAllGuildInvites(client) {
  for (const guild of client.guilds.cache.values()) {
    const settings = getModSettings(guild.id);
    if (!settings.inviteTrackingEnabled) continue;
    await cacheGuildInvites(client, guild);
  }
}

async function resolveUsedInvite(client, member) {
  const guild = member.guild;
  const settings = getModSettings(guild.id);
  if (!settings.inviteTrackingEnabled) return null;

  const before = client.inviteCache?.get(guild.id) || new Map();
  const afterInvites = await guild.invites.fetch().catch(() => null);
  if (!afterInvites) return null;

  let used = null;
  const afterMap = new Map();

  for (const invite of afterInvites.values()) {
    afterMap.set(invite.code, invite.uses || 0);
    const prevUses = before.get(invite.code) || 0;
    if ((invite.uses || 0) > prevUses) {
      used = { code: invite.code, inviterId: invite.inviter?.id || null };
    }
    upsertInvite(invite.code, guild.id, invite.inviter?.id || null, invite.uses || 0);
  }

  if (!used) {
    for (const [code, uses] of before.entries()) {
      if (!afterMap.has(code)) {
        used = { code, inviterId: null };
        deleteInvite(code);
        break;
      }
    }
  }

  client.inviteCache?.set(guild.id, afterMap);

  if (used) {
    recordInviteJoin(guild.id, member.id, used.inviterId, used.code);
  } else {
    recordInviteJoin(guild.id, member.id, null, null); // انضم بدون دعوة معروفة (Vanity URL / انضمام بوت مثلاً)
  }

  return used;
}

module.exports = { cacheGuildInvites, cacheAllGuildInvites, resolveUsedInvite };
