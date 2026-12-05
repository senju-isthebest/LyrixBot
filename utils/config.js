require('dotenv').config();

const parseIds = (value) => String(value || '')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);

const OWNER_IDS = parseIds(process.env.OWNER_IDS);
const PROTECTED_ACCOUNT_IDS = [...new Set([...OWNER_IDS, ...parseIds(process.env.PROTECTED_ACCOUNT_IDS)])];

const config = {
  MESSAGES_PER_POINT      : 300,
  VOICE_HOURS_PER_POINT   : 10,
  VOICE_MINUTES_PER_POINT : 10 * 60,

  VOICE_CHECK_INTERVAL_MS : 60_000,

  EXCLUDED_CHANNEL_IDS: [],

  TRACKING_CHANNEL_IDS: [],

  POINTS_LOG_CHANNEL_ID: '',

  ALLOWED_ROLE_IDS: [],

  ALLOWED_ADMIN_ROLE_IDS: [],

  SUPER_ADMIN_ROLE_IDS: [],

  ALLOWED_VIEW_ROLE_IDS: [],

  ALLOWED_COMMAND_CHANNEL_IDS: [],

  OWNER_IDS,
  OWNER_PREFIX: '$',

  PROMOTION_REQUESTS_CHANNEL_ID: '',

  PROMOTION_ANNOUNCEMENTS_CHANNEL_ID: '',

  PROMOTION_APPROVER_ROLE_IDS: [],

  WELCOME_ENABLED     : true,
  WELCOME_CHANNEL_ID  : '',
  WELCOME_MESSAGE     : 'هلا وغلا {user} 👋 حياك في **{server}**! أنت العضو رقم **{memberCount}**.',
  WELCOME_DM_ENABLED  : false,

  LEAVE_ENABLED       : true,
  LEAVE_CHANNEL_ID    : '',
  LEAVE_MESSAGE       : 'ودّعنا {username} 👋 — بقي **{memberCount}** عضو بالسيرفر.',

  SUGGESTIONS_CHANNEL_ID: '',

  BIRTHDAY_CHANNEL_ID: '',
  BIRTHDAY_ROLE_ID   : '',

  TICKET_CATEGORY_ID     : '',
  TICKET_STAFF_ROLE_ID   : '',
  TICKET_LOG_CHANNEL_ID  : '',
  TICKET_WELCOME_MESSAGE : 'أهلاً {user}! فريق الدعم بيوصلك قريباً. اشرح مشكلتك بالتفصيل وانتظر 🙏',
  TICKET_CLAIM_POINTS    : 0,
  TICKET_SLA_FIRST_RESPONSE_MINUTES: 0,
  TICKET_SLA_ALERT_ENABLED: false,
  TICKET_REOPEN_DAYS: 7,
  TICKET_AUTO_CLOSE_HOURS: 0,
  TICKET_AUTO_CLOSE_GRACE_HOURS: 24,
  TICKET_MAX_OPEN_PER_USER: 1,
  TICKET_CLAIM_POINTS_ON_CLOSE: true,

  WEEKLY_DIGEST_ENABLED: false,
  WEEKLY_DIGEST_CHANNEL_ID: '',
  STARBOARD_ENABLED   : false, // اتركها false حتى تضبط القناة
  STARBOARD_CHANNEL_ID: '',
  STARBOARD_EMOJI     : '⭐',
  STARBOARD_THRESHOLD : 3, // عدد الريأكشنز المطلوب لنشر الرسالة بالستاربورد

  GIVEAWAY_HOST_ROLE_IDS: [], // فارغة = فقط Administrator

  DAILY_ENABLED       : false,
  DAILY_BASE_POINTS   : 5,  // نقاط كل مطالبة
  DAILY_STREAK_BONUS  : 1,  // نقاط إضافية عن كل يوم تتابع (بعد اليوم الأول)
  DAILY_STREAK_CAP    : 7,  // أقصى عدد أيام تتابع يُحسب بونصه

  RANK_CARD_THEME     : 'cyberpunk',
  BOT_LANGUAGE        : 'ar',
  AUTOMOD_STRIKE_LIMIT        : 0,
  AUTOMOD_STRIKE_WINDOW_MIN   : 10,
  AUTOMOD_STRIKE_TIMEOUT_MIN  : 30,

  COLOR_PRIMARY : 0x5865F2,
  COLOR_SUCCESS : 0x57F287,
  COLOR_ERROR   : 0xED4245,
  COLOR_GOLD    : 0xFFD700,
  COLOR_ORANGE  : 0xFF8C00,
  COLOR_PURPLE  : 0x9B59B6,
  COLOR_CYAN    : 0x00D4FF,

  PROTECTED_ACCOUNT_IDS,

  APPLICATION_REVIEWER_ROLE_ID: '',

  APPLY_COOLDOWN_DAYS: 7,

  DEMOTION_APPROVER_ROLE_IDS: [],

  ANTINUKE_ENABLED         : true,
  ANTINUKE_WINDOW_MS       : 10_000, // النافذة الزمنية لحساب الأحداث المتتالية
  ANTINUKE_BAN_THRESHOLD   : 3,      // عدد الحظر المتتالي المسموح قبل التدخل
  ANTINUKE_KICK_THRESHOLD  : 4,      // عدد الطرد المتتالي المسموح قبل التدخل
  ANTINUKE_ROLE_DELETE_THRESHOLD: 2, // عدد حذف الرتب المتتالي المسموح قبل التدخل
  ANTINUKE_QUARANTINE_ROLE_ID: '',

  MODERATION_ROLE_IDS: [],
  MODERATION_BAN_ROLE_IDS: [],

  GLOBAL_RATE_LIMIT_ENABLED: true,
  GLOBAL_RATE_LIMIT_MAX: 8,             // أقصى عدد أوامر
  GLOBAL_RATE_LIMIT_WINDOW_SECONDS: 10, // خلال هالمدة (ثواني)

  DATA_RETENTION_DAYS: 0,

  MOD_LOG_CHANNEL_ID: '',

  TEXT_COMMANDS_ENABLED_DEFAULT: true,
  TEXT_COMMAND_PREFIX_DEFAULT  : '!',

  // أقصى عدد رسائل يمكن حذفها دفعة وحدة بأمر purge/clear
  MODERATION_MAX_PURGE: 100,

  MODERATION_WARN_TIMEOUT_AT: 0,
  MODERATION_WARN_TIMEOUT_MINUTES: 60,
  MODERATION_WARN_KICK_AT: 0,
  MODERATION_WARN_BAN_AT: 0,
  MODERATION_WARN_EXPIRY_DAYS: 0,

  INVITE_TRACKING_ENABLED_DEFAULT: true,

  WEBHOOK_RELAY_TIMEOUT_MS: 5000,
  TWITCH_CLIENT_ID: '',
  TWITCH_CLIENT_SECRET: '',
};

try {
  Object.assign(config, require('./config.local'));
} catch (err) {
  if (err.code !== 'MODULE_NOT_FOUND') throw err;
}

module.exports = config;
