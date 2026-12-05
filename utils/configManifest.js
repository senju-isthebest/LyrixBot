const CONFIG_MANIFEST = [
  {
    groupEmoji: '🎫',
    groupKey: 'tickets',
    fields: [
      { key: 'TICKET_CATEGORY_ID', type: 'channel' },
      { key: 'TICKET_STAFF_ROLE_ID', type: 'role' },
      { key: 'TICKET_LOG_CHANNEL_ID', type: 'channel' },
      { key: 'TICKET_CLAIM_POINTS', type: 'number', integer: true, min: 0 },
      { key: 'TICKET_CLAIM_POINTS_ON_CLOSE', type: 'boolean' },
      { key: 'TICKET_MAX_OPEN_PER_USER', type: 'number', integer: true, min: 1, max: 10 },
      { key: 'TICKET_AUTO_CLOSE_HOURS', type: 'number', integer: true, min: 0, max: 720 },
      { key: 'TICKET_SLA_FIRST_RESPONSE_MINUTES', type: 'number', integer: true, min: 0, max: 10080 },
      { key: 'TICKET_SLA_ALERT_ENABLED', type: 'boolean' },
      { key: 'TICKET_REOPEN_DAYS', type: 'number', integer: true, min: 0, max: 90 },
      { key: 'TICKET_AUTO_CLOSE_GRACE_HOURS', type: 'number', integer: true, min: 1, max: 168 },
    ],
  },
  {
    groupEmoji: '🛡️',
    groupKey: 'moderation',
    fields: [
      { key: 'MODERATION_ROLE_IDS', type: 'roleList' },
      { key: 'MODERATION_BAN_ROLE_IDS', type: 'roleList' },
      { key: 'MODERATION_WARN_TIMEOUT_AT', type: 'number', integer: true, min: 0, max: 100 },
      { key: 'MODERATION_WARN_TIMEOUT_MINUTES', type: 'number', integer: true, min: 1, max: 40320 },
      { key: 'MODERATION_WARN_KICK_AT', type: 'number', integer: true, min: 0, max: 100 },
      { key: 'MODERATION_WARN_BAN_AT', type: 'number', integer: true, min: 0, max: 100 },
      { key: 'MODERATION_WARN_EXPIRY_DAYS', type: 'number', integer: true, min: 0, max: 3650 },
    ],
  },
  {
    groupEmoji: '🚦',
    groupKey: 'rateLimit',
    fields: [
      { key: 'GLOBAL_RATE_LIMIT_ENABLED', type: 'boolean' },
      { key: 'GLOBAL_RATE_LIMIT_MAX', type: 'number', integer: true, min: 1 },
      { key: 'GLOBAL_RATE_LIMIT_WINDOW_SECONDS', type: 'number', integer: true, min: 1 },
    ],
  },
  {
    groupEmoji: '🗄️',
    groupKey: 'dataRetention',
    fields: [
      { key: 'DATA_RETENTION_DAYS', type: 'number', integer: true, min: 0 },
    ],
  },
  {
    groupEmoji: '💡',
    groupKey: 'suggestions',
    fields: [
      { key: 'SUGGESTIONS_CHANNEL_ID', type: 'channel' },
    ],
  },
  {
    groupEmoji: '🚨',
    groupKey: 'antinuke',
    fields: [
      { key: 'ANTINUKE_QUARANTINE_ROLE_ID', type: 'role' },
      { key: 'ANTINUKE_ROLE_DELETE_THRESHOLD', type: 'number', integer: true, min: 1 },
    ],
  },
  {
    groupEmoji: '🎉',
    groupKey: 'giveaways',
    fields: [
      { key: 'GIVEAWAY_HOST_ROLE_IDS', type: 'roleList' },
    ],
  },
  {
    groupEmoji: '🛡️',
    groupKey: 'automodEscalation',
    fields: [
      { key: 'AUTOMOD_STRIKE_LIMIT', type: 'number', integer: true, min: 0, max: 50 },
      { key: 'AUTOMOD_STRIKE_WINDOW_MIN', type: 'number', integer: true, min: 1, max: 1440 },
      { key: 'AUTOMOD_STRIKE_TIMEOUT_MIN', type: 'number', integer: true, min: 1, max: 40320 },
    ],
  },
  {
    groupEmoji: '🌐',
    groupKey: 'botLanguage',
    fields: [
      { key: 'BOT_LANGUAGE', type: 'select', options: ['auto', ...require('./languages').SUPPORTED_CODES] },
    ],
  },
  {
    groupEmoji: '🎴',
    groupKey: 'rankCard',
    fields: [
      { key: 'RANK_CARD_THEME', type: 'select', options: ['cyberpunk', 'void', 'slate', 'light'] },
    ],
  },
  {
    groupEmoji: '🔥',
    groupKey: 'daily',
    fields: [
      { key: 'DAILY_ENABLED', type: 'boolean' },
      { key: 'DAILY_BASE_POINTS', type: 'number', integer: true, min: 0, max: 1000 },
      { key: 'DAILY_STREAK_BONUS', type: 'number', integer: true, min: 0, max: 100 },
      { key: 'DAILY_STREAK_CAP', type: 'number', integer: true, min: 0, max: 365 },
    ],
  },
  {
    groupEmoji: '📈',
    groupKey: 'promotions',
    fields: [
      { key: 'PROMOTION_REQUESTS_CHANNEL_ID', type: 'channel' },
      { key: 'PROMOTION_ANNOUNCEMENTS_CHANNEL_ID', type: 'channel' },
      { key: 'PROMOTION_APPROVER_ROLE_IDS', type: 'roleList' },
      { key: 'DEMOTION_APPROVER_ROLE_IDS', type: 'roleList' },
    ],
  },
  {
    groupEmoji: '📋',
    groupKey: 'applications',
    fields: [
      { key: 'APPLICATION_REVIEWER_ROLE_ID', type: 'role' },
      { key: 'APPLY_COOLDOWN_DAYS', type: 'number', integer: true, min: 0 },
    ],
  },
  {
    groupEmoji: '📰',
    groupKey: 'weeklyDigest',
    fields: [
      { key: 'WEEKLY_DIGEST_ENABLED', type: 'boolean' },
      { key: 'WEEKLY_DIGEST_CHANNEL_ID', type: 'channel' },
    ],
  },
  {
    groupEmoji: '⭐',
    groupKey: 'starboard',
    fields: [
      { key: 'STARBOARD_CHANNEL_ID', type: 'channel' },
    ],
  },
  {
    groupEmoji: '⭐',
    groupKey: 'points',
    fields: [
      { key: 'POINTS_LOG_CHANNEL_ID', type: 'channel' },
    ],
  },
  {
    groupEmoji: '🌐',
    groupKey: 'commandRestrictions',
    fields: [
      { key: 'ALLOWED_COMMAND_CHANNEL_IDS', type: 'channelList' },
      { key: 'EXCLUDED_CHANNEL_IDS', type: 'channelList' },
    ],
  },
  {
    groupEmoji: '🎂',
    groupKey: 'birthdays',
    fields: [
      { key: 'BIRTHDAY_CHANNEL_ID', type: 'channel' },
      { key: 'BIRTHDAY_ROLE_ID', type: 'role' },
    ],
  },
  {
    groupEmoji: '🔴',
    groupKey: 'twitch',
    fields: [
      { key: 'TWITCH_CLIENT_ID', type: 'text' },
      { key: 'TWITCH_CLIENT_SECRET', type: 'text' },
    ],
  },
  {
    groupEmoji: '📋',
    groupKey: 'apply',
    fields: [
      { key: 'APPLY_RESULTS_CHANNEL_ID', type: 'channel' },
      { key: 'APPLY_REVIEW_CHANNEL_ID', type: 'channel' },
      { key: 'APPLY_APPROVED_ROLE_IDS', type: 'roleList' },
    ],
  },
  {
    groupEmoji: '🤖',
    groupKey: 'shopProbot',
    fields: [
      { key: 'PROBOT_BANK_USER_ID', type: 'text' },
      { key: 'PROBOT_BOT_ID', type: 'text' },
    ],
  },
  {
    groupEmoji: '🔐',
    groupKey: 'dashboardPerms',
    fields: [
      { key: 'ALLOWED_ROLE_IDS', type: 'roleList' },
      { key: 'ALLOWED_ADMIN_ROLE_IDS', type: 'roleList' },
      { key: 'ALLOWED_VIEW_ROLE_IDS', type: 'roleList' },
      { key: 'SUPER_ADMIN_ROLE_IDS', type: 'roleList' },
    ],
  },
];

const ALL_MANIFEST_KEYS = CONFIG_MANIFEST.flatMap(g => g.fields.map(f => f.key));

const CROSS_GUILD_REFERENCE_TYPES = ['role', 'roleList', 'channel', 'channelList'];
const CROSS_GUILD_REFERENCE_FIELDS = CONFIG_MANIFEST.flatMap(g => g.fields)
  .filter(f => CROSS_GUILD_REFERENCE_TYPES.includes(f.type))
  .map(f => f.key);

module.exports = { CONFIG_MANIFEST, ALL_MANIFEST_KEYS, CROSS_GUILD_REFERENCE_FIELDS };
