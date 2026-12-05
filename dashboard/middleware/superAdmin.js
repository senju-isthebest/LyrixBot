'use strict';
function isSuperAdmin(req) {
  const { getConfig } = require('../../utils/configResolver');
  const superAdminRoleIds = getConfig(req.guildId, 'SUPER_ADMIN_ROLE_IDS') || [];
  if (superAdminRoleIds.length === 0) return true;
  const memberRoleIds = req.userTier?.member?.roles || [];
  return superAdminRoleIds.some(id => memberRoleIds.includes(id));
}
module.exports = { isSuperAdmin };
