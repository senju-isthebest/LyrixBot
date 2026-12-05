'use strict';
const BACKUP_TABLES = [
  'guild_settings', 'command_settings', 'level_roles', 'auto_responses',
  'reaction_roles', 'starboard_posts', 'config_overrides', 'command_aliases',
  'ticket_staff_members', 'webhook_relays', 'panels', 'automod_custom_rules',
  'verification_settings', 'confession_settings', 'slowmode_automation',
  'automation_rules', 'apply_types',
  'apply_questions',
];

const ID_BOUND_TABLES = ['automation_rules', 'apply_types', 'apply_questions'];

module.exports = { BACKUP_TABLES, ID_BOUND_TABLES };
