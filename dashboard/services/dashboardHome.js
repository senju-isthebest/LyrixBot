'use strict';
function dashboardHomeFor(req) {
  if (!req.session?.user) return '/auth/discord';
  if (!req.session.activeGuildId) return '/servers';
  switch (req.userTier?.tier) {
    case 'admin': return '/admin';
    case 'staff': return '/staff';
    default: return '/profile';
  }
}

module.exports = { dashboardHomeFor };
