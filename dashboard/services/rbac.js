const { getGuildMember, getGuild } = require('./discordApi');
const staticConfig = require('../../utils/config');
const { getConfig } = require('../../utils/configResolver');
const env = require('../config/env');

const TIER = { GUEST: 'guest', MEMBER: 'member', STAFF: 'staff', ADMIN: 'admin' };

async function isGuildOwner(guildId, discordUserId) {
  try {
    const guild = await getGuild(guildId);
    return guild?.owner_id === discordUserId;
  } catch {
    return false;
  }
}

async function resolveUserTier(discordUserId, guildId = env.DISCORD_GUILD_ID) {
  let member = null;
  try {
    member = await getGuildMember(guildId, discordUserId);
  } catch {
    return { tier: TIER.GUEST, member: null, isAdmin: false, isStaff: false };
  }

  const roleIds = member.roles || [];
  const allowedRoleIds = getConfig(guildId, 'ALLOWED_ROLE_IDS') || staticConfig.ALLOWED_ROLE_IDS || [];
  const allowedAdminRoleIds = getConfig(guildId, 'ALLOWED_ADMIN_ROLE_IDS') || staticConfig.ALLOWED_ADMIN_ROLE_IDS || [];
  const reviewerRoleId = getConfig(guildId, 'APPLICATION_REVIEWER_ROLE_ID') || staticConfig.APPLICATION_REVIEWER_ROLE_ID;
  let isAdmin =
    roleIds.includes(reviewerRoleId) ||
    allowedAdminRoleIds.some(id => roleIds.includes(id));

  if (!isAdmin) isAdmin = await isGuildOwner(guildId, discordUserId);

  const isStaff = allowedRoleIds.length === 0
    ? false
    : allowedRoleIds.some(id => roleIds.includes(id));

  let tier = TIER.MEMBER;
  if (isStaff) tier = TIER.STAFF;
  if (isAdmin) tier = TIER.ADMIN; // الأدمن يرث كل الصلاحيات الأدنى تلقائياً

  return { tier, member, isAdmin, isStaff };
}

module.exports = { resolveUserTier, isGuildOwner, TIER };
