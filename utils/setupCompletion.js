'use strict';

const db = require('./database');

function isTruthySetting(v) {
  return Array.isArray(v) ? v.length > 0 : !!v;
}

const SETUP_CHECKLIST = [
  { key: 'TICKET_CATEGORY_ID', group: 'tickets', labelKey: 'ticketCategory', link: '/admin/system-config',
    core: true, missingKey: 'ticketSystem',
    isSet: (g) => isTruthySetting(db.getConfigOverride(g, 'TICKET_CATEGORY_ID')) },
  { key: 'TICKET_STAFF_ROLE_ID', group: 'tickets', labelKey: 'ticketStaffRole', link: '/admin/system-config',
    core: false,
    isSet: (g) => isTruthySetting(db.getConfigOverride(g, 'TICKET_STAFF_ROLE_ID')) },
  { key: 'MODERATION_ROLE_IDS', group: 'moderation', labelKey: 'moderationRoles', link: '/admin/system-config',
    core: true, missingKey: 'moderationRoles',
    isSet: (g) => isTruthySetting(db.getConfigOverride(g, 'MODERATION_ROLE_IDS')) },
  { key: 'modLogChannelId', group: 'moderation', labelKey: 'modLogChannel', link: '/admin/moderation',
    core: false,
    isSet: (g) => !!db.getModSettings(g).modLogChannelId },
  { key: 'auditLogChannelId', group: 'logs', labelKey: 'auditLogChannel', link: '/admin/audit-log',
    core: false,
    isSet: (g) => !!db.getAuditLogSettings(g).channelId },
  { key: 'welcomeEnabled', group: 'welcome', labelKey: 'welcomeEnabled', link: '/admin/welcome',
    core: false,
    isSet: (g) => !!(db.getGuildSettings(g) || {}).welcome_enabled },
  { key: 'verificationEnabled', group: 'protection', labelKey: 'verificationEnabled', link: '/admin/system-config',
    core: false,
    isSet: (g) => !!db.getVerificationSettings(g).enabled },
  { key: 'antiraidEnabled', group: 'protection', labelKey: 'antiraidEnabled', link: '/admin/antiraid',
    core: false,
    isSet: (g) => !!db.getAntiRaidSettings(g).enabled },
  { key: 'ALLOWED_ADMIN_ROLE_IDS', group: 'access', labelKey: 'dashboardAdminRoles', link: '/admin/system-config',
    core: true, missingKey: 'dashboardAdminRoles',
    isSet: (g) => isTruthySetting(db.getConfigOverride(g, 'ALLOWED_ADMIN_ROLE_IDS')) },
  { key: 'APPLICATION_REVIEWER_ROLE_ID', group: 'access', labelKey: 'applicationReviewerRole', link: '/admin/system-config',
    core: true, missingKey: 'applicationReviewerRole',
    isSet: (g) => isTruthySetting(db.getConfigOverride(g, 'APPLICATION_REVIEWER_ROLE_ID')) },
  { key: 'SUGGESTIONS_CHANNEL_ID', group: 'engagement', labelKey: 'suggestionsChannel', link: '/admin/system-config',
    core: true, missingKey: 'suggestionsChannel',
    isSet: (g) => isTruthySetting(db.getConfigOverride(g, 'SUGGESTIONS_CHANNEL_ID')) },
];

function computeSetupCompletion(guildId, branded) {
  const coreChecks = SETUP_CHECKLIST.filter(c => c.core);
  const missing = [];
  for (const check of coreChecks) {
    if (!check.isSet(guildId)) missing.push(check.missingKey);
  }
  if (!branded) missing.push('branding');
  const total = coreChecks.length + 1; // +1 للبراندنج
  const done = total - missing.length;
  return { percent: Math.round((done / total) * 100), missing };
}

function computeSetupChecklist(guildId) {
  const groups = [];
  const byGroup = new Map();
  for (const check of SETUP_CHECKLIST) {
    if (!byGroup.has(check.group)) {
      const g = { groupKey: check.group, items: [] };
      byGroup.set(check.group, g);
      groups.push(g);
    }
    byGroup.get(check.group).items.push({ labelKey: check.labelKey, link: check.link, done: check.isSet(guildId) });
  }
  const totalItems = SETUP_CHECKLIST.length;
  const doneItems = SETUP_CHECKLIST.filter(c => c.isSet(guildId)).length;
  const percent = totalItems > 0 ? Math.round((doneItems / totalItems) * 100) : 0;
  return { groups, percent, doneItems, totalItems };
}

module.exports = { SETUP_CHECKLIST, computeSetupCompletion, computeSetupChecklist };
