const Database = require('better-sqlite3');
const path     = require('path');

const dbPath = process.env.DATABASE_PATH || path.join(__dirname, '..', 'data.db');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    user_id       TEXT NOT NULL,
    guild_id      TEXT NOT NULL,
    points        INTEGER DEFAULT 0,
    message_count INTEGER DEFAULT 0,
    voice_minutes INTEGER DEFAULT 0,
    PRIMARY KEY (user_id, guild_id)
  );

  CREATE TABLE IF NOT EXISTS point_history (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL,
    guild_id   TEXT NOT NULL,
    delta      INTEGER NOT NULL,
    reason     TEXT NOT NULL,
    by_user_id TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS promotion_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     TEXT NOT NULL,
    guild_id    TEXT NOT NULL,
    from_tier   TEXT,
    to_tier     TEXT NOT NULL,
    action      TEXT NOT NULL DEFAULT 'promotion', -- 'promotion' أو 'demotion'
    notified_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS promotion_requests (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      TEXT NOT NULL,
    guild_id     TEXT NOT NULL,
    from_tier    TEXT NOT NULL,
    to_tier      TEXT NOT NULL,
    points_at_request INTEGER NOT NULL,
    message_id   TEXT,
    channel_id   TEXT,
    status       TEXT DEFAULT 'pending',
    approved_by  TEXT,
    approved_at  TEXT,
    created_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS server_bonuses (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id          TEXT NOT NULL,
    multiplier        REAL NOT NULL,
    start_timestamp   INTEGER NOT NULL,
    end_timestamp     INTEGER NOT NULL,
    activated_by_id   TEXT NOT NULL,
    status            TEXT NOT NULL DEFAULT 'active',
    created_at        TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_server_bonuses_active
    ON server_bonuses (guild_id, status, end_timestamp);

  CREATE TABLE IF NOT EXISTS applications (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id        TEXT NOT NULL,
    guild_id       TEXT NOT NULL,
    type           TEXT NOT NULL,
    answers        TEXT NOT NULL,
    status         TEXT NOT NULL DEFAULT 'pending', -- pending | accepted | rejected
    published      INTEGER NOT NULL DEFAULT 0,      -- 1 = تم الإعلان عنه في /apply-publish
    log_channel_id TEXT,
    log_message_id TEXT,
    reviewed_by    TEXT,
    reason         TEXT,
    created_at     TEXT DEFAULT (datetime('now','localtime')),
    reviewed_at    TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_applications_pending
    ON applications (user_id, guild_id, status);

  CREATE INDEX IF NOT EXISTS idx_applications_unpublished
    ON applications (guild_id, status, published);

  CREATE TABLE IF NOT EXISTS apply_settings (
    guild_id         TEXT PRIMARY KEY,
    is_open          INTEGER NOT NULL DEFAULT 1,
    panel_channel_id TEXT,
    panel_message_id TEXT,
    updated_at       TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS apply_blacklist (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL,
    guild_id   TEXT NOT NULL,
    reason     TEXT,
    blocked_by TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    UNIQUE(user_id, guild_id)
  );

  CREATE TABLE IF NOT EXISTS staff_absence (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL,
    guild_id   TEXT NOT NULL,
    reason     TEXT,
    start_at   TEXT DEFAULT (datetime('now','localtime')),
    end_at     TEXT,
    active     INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_staff_absence_active
    ON staff_absence (guild_id, active);

  CREATE TABLE IF NOT EXISTS user_settings (
    user_id    TEXT NOT NULL,
    guild_id   TEXT NOT NULL,
    dm_enabled INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (user_id, guild_id)
  );

  CREATE TABLE IF NOT EXISTS seasons (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    name       TEXT NOT NULL,
    started_at TEXT DEFAULT (datetime('now','localtime')),
    ended_at   TEXT,
    status     TEXT NOT NULL DEFAULT 'active' -- active | archived
  );

  CREATE TABLE IF NOT EXISTS season_archive (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id     INTEGER NOT NULL,
    guild_id      TEXT NOT NULL,
    user_id       TEXT NOT NULL,
    points        INTEGER NOT NULL,
    message_count INTEGER NOT NULL,
    voice_minutes INTEGER NOT NULL,
    rank          INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_season_archive_season
    ON season_archive (season_id, rank);

  CREATE TABLE IF NOT EXISTS antinuke_incidents (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id    TEXT NOT NULL,
    executor_id TEXT NOT NULL,
    action_type TEXT NOT NULL,
    target_id   TEXT,
    response    TEXT,
    created_at  TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS command_settings (
    command_name       TEXT PRIMARY KEY,
    enabled             INTEGER NOT NULL DEFAULT 1,
    allowed_channel_ids TEXT NOT NULL DEFAULT '[]',
    allowed_role_ids    TEXT NOT NULL DEFAULT '[]',
    cooldown_seconds    INTEGER NOT NULL DEFAULT 3,
    updated_at          TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS apply_questions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    type         TEXT NOT NULL,
    question_key TEXT NOT NULL,
    label        TEXT NOT NULL,
    position     INTEGER NOT NULL DEFAULT 0,
    active       INTEGER NOT NULL DEFAULT 1
  );

  CREATE INDEX IF NOT EXISTS idx_apply_questions_type ON apply_questions (type, position);

  CREATE TABLE IF NOT EXISTS notifications (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    user_id    TEXT,              -- NULL = بث عام لكل المستخدمين
    title      TEXT NOT NULL,
    body       TEXT,
    level      TEXT NOT NULL DEFAULT 'info', -- info | success | warning | error
    is_read    INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (guild_id, user_id, is_read);

  CREATE TABLE IF NOT EXISTS notification_prefs (
    guild_id    TEXT NOT NULL,
    user_id     TEXT NOT NULL,
    min_level   TEXT NOT NULL DEFAULT 'all',
    muted_until TEXT,
    updated_at  TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (guild_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS notification_reads (
    notification_id INTEGER NOT NULL,
    user_id         TEXT NOT NULL,
    read_at         TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (notification_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS automation_rules (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id         TEXT NOT NULL,
    name             TEXT NOT NULL,
    trigger_type     TEXT NOT NULL,           -- member_join | member_leave | message_keyword
    trigger_config   TEXT NOT NULL DEFAULT '{}',
    actions          TEXT NOT NULL DEFAULT '[]',
    cooldown_seconds INTEGER NOT NULL DEFAULT 0,
    active           INTEGER NOT NULL DEFAULT 1,
    run_count        INTEGER NOT NULL DEFAULT 0,
    last_run_at      TEXT,
    created_by       TEXT,
    created_at       TEXT DEFAULT (datetime('now','localtime')),
    updated_at       TEXT DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_automation_rules_guild ON automation_rules (guild_id, trigger_type, active);
  CREATE TABLE IF NOT EXISTS automation_cooldowns (
    rule_id     INTEGER NOT NULL,
    user_id     TEXT NOT NULL,
    last_run_ms INTEGER NOT NULL,
    PRIMARY KEY (rule_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS automation_runs (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_id    INTEGER NOT NULL,
    guild_id   TEXT NOT NULL,
    user_id    TEXT,
    status     TEXT NOT NULL,                 -- ok | partial | failed
    detail     TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_automation_runs_rule ON automation_runs (guild_id, rule_id, id);
  CREATE TABLE IF NOT EXISTS automation_delayed (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id      TEXT NOT NULL,
    rule_id       INTEGER NOT NULL,
    user_id       TEXT NOT NULL,
    action        TEXT NOT NULL,
    run_at_ms     INTEGER NOT NULL,
    status        TEXT NOT NULL DEFAULT 'pending',   -- pending | running | done | failed | cancelled | expired
    claimed_at_ms INTEGER,
    detail        TEXT,
    created_at    TEXT DEFAULT (datetime('now','localtime')),
    finished_at   TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_automation_delayed_due ON automation_delayed (status, run_at_ms);
  CREATE INDEX IF NOT EXISTS idx_automation_delayed_guild ON automation_delayed (guild_id, status, id);

  CREATE TABLE IF NOT EXISTS apply_types (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id          TEXT NOT NULL,
    type_key          TEXT NOT NULL,
    label             TEXT NOT NULL,
    button_label      TEXT NOT NULL,
    modal_title       TEXT NOT NULL,
    review_channel_id TEXT,
    role_ids          TEXT NOT NULL DEFAULT '[]',
    active            INTEGER NOT NULL DEFAULT 1,
    position          INTEGER NOT NULL DEFAULT 0,
    created_by        TEXT,
    created_at        TEXT DEFAULT (datetime('now','localtime')),
    updated_at        TEXT DEFAULT (datetime('now','localtime')),
    UNIQUE (guild_id, type_key)
  );

  CREATE TABLE IF NOT EXISTS notifications_archive (
    id          INTEGER PRIMARY KEY,   -- نفس id الأصلي
    guild_id    TEXT NOT NULL,
    user_id     TEXT,
    title       TEXT NOT NULL,
    body        TEXT,
    level       TEXT NOT NULL DEFAULT 'info',
    is_read     INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT,
    archived_at TEXT DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_archive_guild ON notifications_archive (guild_id, created_at);
  CREATE TABLE IF NOT EXISTS notification_reads_archive (
    notification_id INTEGER NOT NULL,
    user_id         TEXT NOT NULL,
    read_at         TEXT,
    PRIMARY KEY (notification_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS activity_feed (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    message    TEXT NOT NULL,
    icon       TEXT DEFAULT '✨',
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_activity_feed_guild ON activity_feed (guild_id, id);

  CREATE TABLE IF NOT EXISTS sessions (
    sid        TEXT PRIMARY KEY,
    sess       TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

  CREATE TABLE IF NOT EXISTS guild_settings (
    guild_id             TEXT PRIMARY KEY,
    welcome_enabled      INTEGER,
    welcome_channel_id   TEXT,
    welcome_message      TEXT,
    welcome_dm_enabled   INTEGER,
    leave_enabled        INTEGER,
    leave_channel_id     TEXT,
    leave_message        TEXT,
    mod_log_channel_id   TEXT,
    text_commands_enabled INTEGER,
    text_command_prefix  TEXT,
    invite_tracking_enabled INTEGER,
    updated_at           TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS warnings (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    user_id      TEXT NOT NULL,
    moderator_id TEXT NOT NULL,
    reason       TEXT NOT NULL DEFAULT 'غير محدد',
    active       INTEGER NOT NULL DEFAULT 1,
    created_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_warnings_user ON warnings (guild_id, user_id, active);

  CREATE TABLE IF NOT EXISTS mod_actions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    user_id      TEXT,
    moderator_id TEXT NOT NULL,
    action_type  TEXT NOT NULL,   -- warn | timeout | untimeout | kick | ban | unban | purge
    reason       TEXT,
    duration_ms  INTEGER,
    meta         TEXT,            -- JSON extra info (e.g. purge count, channel id)
    created_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_mod_actions_guild ON mod_actions (guild_id, id);
  CREATE INDEX IF NOT EXISTS idx_mod_actions_user ON mod_actions (guild_id, user_id);

  CREATE TABLE IF NOT EXISTS invites (
    code       TEXT PRIMARY KEY,
    guild_id   TEXT NOT NULL,
    inviter_id TEXT,
    uses       INTEGER NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_invites_guild ON invites (guild_id);

  CREATE TABLE IF NOT EXISTS invite_joins (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id    TEXT NOT NULL,
    user_id     TEXT NOT NULL,
    inviter_id  TEXT,
    invite_code TEXT,
    joined_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_invite_joins_guild ON invite_joins (guild_id, inviter_id);

  CREATE TABLE IF NOT EXISTS ticket_transcripts (
    ticket_id  INTEGER PRIMARY KEY,
    guild_id   TEXT NOT NULL,
    content    TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS webhook_relays (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    url        TEXT NOT NULL,
    events     TEXT NOT NULL DEFAULT '[]', -- JSON array: application|antinuke|ticket|modaction|suggestion
    label      TEXT,
    enabled    INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_webhook_relays_guild ON webhook_relays (guild_id);

  CREATE TABLE IF NOT EXISTS server_audit_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    event_type TEXT NOT NULL, -- member_join | member_leave | message_delete | message_edit |
    actor_id   TEXT,
    target_id  TEXT,
    details    TEXT, -- JSON
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_server_audit_guild ON server_audit_log (guild_id, id);
  CREATE INDEX IF NOT EXISTS idx_server_audit_type ON server_audit_log (guild_id, event_type);

  CREATE TABLE IF NOT EXISTS config_overrides (
    guild_id   TEXT NOT NULL,
    key        TEXT NOT NULL,
    value      TEXT NOT NULL, -- JSON مُشفّر (نص/رقم/مصفوفة/بولياني)
    updated_at TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (guild_id, key)
  );

  CREATE TABLE IF NOT EXISTS promotion_tiers (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id        TEXT NOT NULL,
    position        INTEGER NOT NULL,
    name            TEXT NOT NULL,
    role_id         TEXT NOT NULL,
    points_required INTEGER,
    UNIQUE (guild_id, position)
  );
  CREATE INDEX IF NOT EXISTS idx_promotion_tiers_guild ON promotion_tiers (guild_id, position);

  CREATE TABLE IF NOT EXISTS panels (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id    TEXT NOT NULL,
    name        TEXT NOT NULL,       -- اسم داخلي للوحة (لا يظهر للأعضاء)
    channel_id  TEXT,
    message_id  TEXT,
    title       TEXT,
    description TEXT,
    color       TEXT DEFAULT '5865F2', -- هيكس بدون #
    footer      TEXT,
    image_url   TEXT,
    thumbnail_url TEXT,
    created_by  TEXT,
    created_at  TEXT DEFAULT (datetime('now','localtime')),
    updated_at  TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_panels_guild ON panels (guild_id);

  CREATE TABLE IF NOT EXISTS panel_buttons (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    panel_id     INTEGER NOT NULL,
    label        TEXT NOT NULL,
    emoji        TEXT,
    style        TEXT NOT NULL DEFAULT 'Primary', -- Primary|Secondary|Success|Danger
    action_type  TEXT NOT NULL,
    action_value TEXT,          -- role ID أو نص الرسالة حسب النوع
    position     INTEGER NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_panel_buttons_panel ON panel_buttons (panel_id);

  CREATE TABLE IF NOT EXISTS automod_custom_rules (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id      TEXT NOT NULL,
    rule_type     TEXT NOT NULL,
    enabled       INTEGER NOT NULL DEFAULT 1,
    config        TEXT,          -- JSON: { words: [...] } أو { threshold: 5 } إلخ
    action        TEXT NOT NULL DEFAULT 'delete', -- delete | warn | timeout
    timeout_ms    INTEGER,
    exempt_role_ids TEXT DEFAULT '[]', -- JSON array
    created_at    TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_automod_custom_guild ON automod_custom_rules (guild_id);

  CREATE TABLE IF NOT EXISTS afk_status (
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    reason     TEXT NOT NULL DEFAULT 'غير متواجد',
    started_at TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (guild_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS reminders (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id    TEXT NOT NULL,
    user_id     TEXT NOT NULL,
    channel_id  TEXT,
    message     TEXT NOT NULL,
    remind_at   TEXT NOT NULL, -- ISO datetime
    fired       INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders (fired, remind_at);

  CREATE TABLE IF NOT EXISTS raid_incidents (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    join_count   INTEGER NOT NULL,
    window_seconds INTEGER NOT NULL,
    action_taken TEXT NOT NULL, -- lockdown | kick_new | verification_required
    created_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_raid_incidents_guild ON raid_incidents (guild_id, id);

  CREATE TABLE IF NOT EXISTS confession_settings (
    guild_id     TEXT PRIMARY KEY,
    enabled      INTEGER NOT NULL DEFAULT 0,
    channel_id   TEXT,
    mod_log_channel_id TEXT, -- قناة سرية تشوف هوية صاحب الاعتراف (اختياري)
    cooldown_seconds INTEGER NOT NULL DEFAULT 300,
    updated_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS confessions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    user_id      TEXT NOT NULL, -- مخزّن للإدارة فقط، ما يظهر بالرسالة العامة
    content      TEXT NOT NULL,
    message_id   TEXT,
    created_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_confessions_guild ON confessions (guild_id, id);

  CREATE TABLE IF NOT EXISTS scheduled_announcements (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    channel_id   TEXT NOT NULL,
    title        TEXT,
    description  TEXT NOT NULL,
    color        TEXT DEFAULT '5865F2',
    send_at      TEXT NOT NULL, -- ISO datetime
    repeat_rule  TEXT,          -- null | 'daily' | 'weekly' | 'monthly'
    sent         INTEGER NOT NULL DEFAULT 0,
    created_by   TEXT,
    created_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_scheduled_announcements_due ON scheduled_announcements (sent, send_at);

  CREATE TABLE IF NOT EXISTS slowmode_automation (
    guild_id       TEXT PRIMARY KEY,
    enabled        INTEGER NOT NULL DEFAULT 0,
    msg_threshold  INTEGER NOT NULL DEFAULT 8,  -- عدد الرسائل
    window_seconds INTEGER NOT NULL DEFAULT 10, -- خلال كم ثانية
    slowmode_seconds INTEGER NOT NULL DEFAULT 10, -- مدة السلو مود المفعّل
    revert_after_seconds INTEGER NOT NULL DEFAULT 300, -- يرجع طبيعي بعد كم ثانية هدوء
    updated_at     TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS feature_flags (
    guild_id     TEXT NOT NULL,
    feature_key  TEXT NOT NULL,
    enabled      INTEGER NOT NULL DEFAULT 1,
    updated_at   TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (guild_id, feature_key)
  );

  CREATE TABLE IF NOT EXISTS dashboard_notices (
    guild_id    TEXT PRIMARY KEY,
    message     TEXT NOT NULL,
    severity    TEXT NOT NULL DEFAULT 'info', -- info | warning | critical
    enabled     INTEGER NOT NULL DEFAULT 0,
    updated_at  TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS shop_products (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id             TEXT NOT NULL,
    name                 TEXT NOT NULL,
    description          TEXT,
    price                REAL NOT NULL,
    currency_label       TEXT NOT NULL DEFAULT 'USD',
    payment_instructions TEXT,
    reward_type          TEXT NOT NULL DEFAULT 'manual', -- add_role | manual
    reward_role_id       TEXT,
    stock                INTEGER, -- NULL = غير محدود
    enabled              INTEGER NOT NULL DEFAULT 1,
    position             INTEGER NOT NULL DEFAULT 0,
    created_at           TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS shop_orders (
    id                       INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id                 TEXT NOT NULL,
    product_id               INTEGER,
    product_name_snapshot    TEXT NOT NULL,
    price_snapshot           REAL NOT NULL,
    currency_label_snapshot  TEXT NOT NULL,
    buyer_user_id            TEXT NOT NULL,
    ticket_id                INTEGER,
    channel_id               TEXT,
    status                   TEXT NOT NULL DEFAULT 'pending', -- pending | confirmed | cancelled
    paypal_order_id          TEXT,
    confirmed_by_user_id     TEXT,
    confirmed_at             TEXT,
    created_at               TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS payment_gateways (
    guild_id     TEXT PRIMARY KEY,
    provider     TEXT NOT NULL DEFAULT 'paypal',
    client_id    TEXT,
    client_secret TEXT,
    webhook_id   TEXT,
    mode         TEXT NOT NULL DEFAULT 'live', -- live | sandbox
    enabled      INTEGER NOT NULL DEFAULT 0,
    updated_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS daily_activity (
    guild_id       TEXT NOT NULL,
    date           TEXT NOT NULL, -- YYYY-MM-DD (بتوقيت السيرفر المحلي)
    message_count  INTEGER NOT NULL DEFAULT 0,
    voice_minutes  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, date)
  );

  CREATE TABLE IF NOT EXISTS command_usage_log (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id      TEXT, -- NULL لو الأمر نُفّذ بمحادثة خاصة (DM)
    command_name  TEXT NOT NULL,
    user_id       TEXT NOT NULL,
    success       INTEGER NOT NULL DEFAULT 1,
    error_message TEXT,
    latency_ms    INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_command_usage_guild_date ON command_usage_log (guild_id, created_at);

  CREATE TABLE IF NOT EXISTS custom_commands (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id              TEXT NOT NULL,
    trigger_word          TEXT NOT NULL, -- بدون البادئة، حروف صغيرة دائماً
    response_type         TEXT NOT NULL DEFAULT 'text', -- text | embed
    response_text         TEXT,
    embed_title           TEXT,
    embed_description     TEXT,
    embed_color           TEXT DEFAULT '5865F2',
    allowed_channel_ids   TEXT NOT NULL DEFAULT '[]',
    allowed_role_ids      TEXT NOT NULL DEFAULT '[]',
    enabled               INTEGER NOT NULL DEFAULT 1,
    uses_count            INTEGER NOT NULL DEFAULT 0,
    created_at            TEXT DEFAULT (datetime('now','localtime')),
    UNIQUE (guild_id, trigger_word)
  );

  CREATE TABLE IF NOT EXISTS mod_cases (
    case_number  INTEGER NOT NULL,
    guild_id     TEXT NOT NULL,
    action_type  TEXT NOT NULL, -- warn | timeout | kick | ban | unban
    user_id      TEXT NOT NULL,
    moderator_id TEXT NOT NULL,
    reason       TEXT,
    reference_id INTEGER, -- id بجدول warnings أو mod_actions المرتبط
    created_at   TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (guild_id, case_number)
  );

  CREATE TABLE IF NOT EXISTS server_backups (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    label      TEXT,
    snapshot   TEXT NOT NULL, -- JSON: { roles: [...], channels: [...] }
    created_by TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_server_backups_guild ON server_backups (guild_id, id);

  CREATE TABLE IF NOT EXISTS api_keys (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    key_hash     TEXT NOT NULL UNIQUE,
    label        TEXT,
    scopes       TEXT NOT NULL DEFAULT '["read"]', -- JSON array: read | write
    created_by   TEXT,
    last_used_at TEXT,
    revoked      INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_api_keys_guild ON api_keys (guild_id);

  CREATE TABLE IF NOT EXISTS stream_watchers (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id      TEXT NOT NULL,
    platform      TEXT NOT NULL, -- twitch | youtube
    channel_handle TEXT NOT NULL, -- اسم القناة/المستخدم بالمنصة
    announce_channel_id TEXT NOT NULL,
    role_id       TEXT, -- رتبة تُمنشن عند البث (اختياري)
    message_template TEXT DEFAULT '🔴 {streamer} بث الحين! {url}',
    last_live_id  TEXT, -- آخر معرّف بث تم إعلانه (لتفادي التكرار)
    is_live       INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_stream_watchers_guild ON stream_watchers (guild_id);

  CREATE TABLE IF NOT EXISTS rss_feeds (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    feed_url     TEXT NOT NULL,
    channel_id   TEXT NOT NULL,
    label        TEXT,
    last_item_guid TEXT, -- آخر عنصر تم نشره (لتفادي التكرار)
    enabled      INTEGER NOT NULL DEFAULT 1,
    created_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_rss_feeds_guild ON rss_feeds (guild_id);

  CREATE TABLE IF NOT EXISTS staff_notes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    author_id  TEXT NOT NULL,
    content    TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_staff_notes_user ON staff_notes (guild_id, user_id);

  CREATE TABLE IF NOT EXISTS watchlist (
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    reason     TEXT,
    added_by   TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (guild_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS redeem_codes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    code       TEXT NOT NULL,
    points     INTEGER NOT NULL,
    max_uses   INTEGER NOT NULL DEFAULT 1,
    uses       INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    created_by TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    UNIQUE(guild_id, code)
  );

  CREATE TABLE IF NOT EXISTS redeem_code_uses (
    code_id      INTEGER NOT NULL,
    user_id      TEXT NOT NULL,
    redeemed_at  TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (code_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS canned_responses (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    tag        TEXT NOT NULL,
    content    TEXT NOT NULL,
    created_by TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    UNIQUE(guild_id, tag)
  );

  CREATE TABLE IF NOT EXISTS sticky_messages (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id        TEXT NOT NULL,
    channel_id      TEXT NOT NULL UNIQUE,
    content         TEXT NOT NULL,
    last_message_id TEXT,
    enabled         INTEGER NOT NULL DEFAULT 1,
    created_at      TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS ticket_departments (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id      TEXT NOT NULL,
    name          TEXT NOT NULL,
    emoji         TEXT,
    category_id   TEXT,
    staff_role_id TEXT,
    created_at    TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS ticket_surveys (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id  INTEGER NOT NULL,
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    rating     INTEGER NOT NULL,
    comment    TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS ban_appeals (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    user_id      TEXT NOT NULL,
    reason       TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'pending', -- pending | approved | denied
    reviewed_by  TEXT,
    review_note  TEXT,
    created_at   TEXT DEFAULT (datetime('now','localtime')),
    reviewed_at  TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_ban_appeals_guild ON ban_appeals (guild_id, status);

  CREATE TABLE IF NOT EXISTS join_to_create_settings (
    guild_id        TEXT PRIMARY KEY,
    enabled         INTEGER NOT NULL DEFAULT 0,
    trigger_channel_id TEXT, -- الروم اللي يدخله العضو عشان يتنشأ له روم
    category_id     TEXT,    -- الفئة اللي تنُشأ تحتها الرومات المؤقتة
    name_template   TEXT DEFAULT '🎧 روم {username}',
    user_limit      INTEGER NOT NULL DEFAULT 0, -- 0 = بدون حد
    updated_at      TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS temp_voice_channels (
    channel_id TEXT PRIMARY KEY,
    guild_id   TEXT NOT NULL,
    owner_id   TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS bot_status_rotation (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    type     TEXT NOT NULL DEFAULT 'watching', -- playing | watching | listening | competing
    text     TEXT NOT NULL, -- يدعم متغيرات: {members} {tickets}
    position INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS verification_settings (
    guild_id             TEXT PRIMARY KEY,
    enabled              INTEGER NOT NULL DEFAULT 0,
    channel_id           TEXT,
    message_id           TEXT,
    verified_role_id     TEXT,
    unverified_role_id   TEXT, -- اختياري: رتبة تُزال عند التوثيق
    min_account_age_hours INTEGER NOT NULL DEFAULT 0,
    welcome_text         TEXT DEFAULT 'اضغط الزر بالأسفل للتوثيق والوصول لباقي السيرفر ✅',
    updated_at           TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS user_achievements (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     TEXT NOT NULL,
    guild_id    TEXT NOT NULL,
    achievement_key TEXT NOT NULL,
    earned_at   TEXT DEFAULT (datetime('now','localtime')),
    UNIQUE(user_id, guild_id, achievement_key)
  );

  CREATE INDEX IF NOT EXISTS idx_user_achievements ON user_achievements (user_id, guild_id);

  CREATE TABLE IF NOT EXISTS reaction_roles (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    emoji      TEXT NOT NULL,
    role_id    TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    UNIQUE(message_id, emoji)
  );

  CREATE INDEX IF NOT EXISTS idx_reaction_roles_message ON reaction_roles (message_id);

  CREATE TABLE IF NOT EXISTS suggestions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    user_id      TEXT NOT NULL,
    content      TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'pending', -- pending | considering | approved | denied | implemented
    channel_id   TEXT,
    message_id   TEXT,
    thread_id    TEXT,
    reviewed_by  TEXT,
    review_reason TEXT,
    created_at   TEXT DEFAULT (datetime('now','localtime')),
    reviewed_at  TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_suggestions_guild ON suggestions (guild_id, status);

  CREATE TABLE IF NOT EXISTS suggestion_votes (
    suggestion_id INTEGER NOT NULL,
    user_id       TEXT NOT NULL,
    vote          TEXT NOT NULL, -- 'up' | 'down'
    PRIMARY KEY (suggestion_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS command_aliases (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id    TEXT NOT NULL,
    command_key TEXT NOT NULL,
    alias       TEXT NOT NULL,
    created_at  TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_command_aliases_unique ON command_aliases (guild_id, alias);

  CREATE TABLE IF NOT EXISTS ticket_staff_members (
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    added_by   TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (guild_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS tickets (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id    TEXT NOT NULL,
    channel_id  TEXT NOT NULL,
    user_id     TEXT NOT NULL,
    subject     TEXT,
    status      TEXT NOT NULL DEFAULT 'open', -- open | claimed | closed
    claimed_by  TEXT,
    closed_by   TEXT,
    created_at  TEXT DEFAULT (datetime('now','localtime')),
    closed_at   TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_tickets_open ON tickets (guild_id, user_id, status);

  CREATE TABLE IF NOT EXISTS bot_profile_requests (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id     INTEGER NOT NULL,
    guild_id      TEXT NOT NULL,
    requested_by  TEXT NOT NULL,
    field         TEXT NOT NULL, -- username | avatar | banner
    old_value     TEXT,
    new_value     TEXT NOT NULL, -- نص للاسم، أو data URI base64 للصورة
    status        TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected
    resolved_by   TEXT,
    resolved_at   TEXT,
    created_at    TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS guild_bot_profiles (
    guild_id     TEXT PRIMARY KEY,
    display_name TEXT,
    avatar_data  TEXT,
    banner_data  TEXT,
    accent_color TEXT,
    embed_footer TEXT,
    welcome_style TEXT,
    updated_by   TEXT,
    updated_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS job_health (
    job_name            TEXT PRIMARY KEY,
    last_success_at     TEXT,
    last_failure_at     TEXT,
    last_error          TEXT,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    total_runs          INTEGER NOT NULL DEFAULT 0,
    total_failures      INTEGER NOT NULL DEFAULT 0,
    alert_sent          INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS notification_queue (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id    TEXT NOT NULL,
    event_type  TEXT NOT NULL, -- new_ticket | new_appeal | new_suggestion
    title       TEXT NOT NULL,
    body        TEXT,
    level       TEXT NOT NULL DEFAULT 'info',
    created_at  TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS dashboard_inbox (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id    TEXT NOT NULL,
    event_type  TEXT NOT NULL,
    title       TEXT NOT NULL,
    body        TEXT,
    level       TEXT NOT NULL DEFAULT 'info',
    link_url    TEXT,
    read        INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_dashboard_inbox_guild ON dashboard_inbox (guild_id, read, id);

  CREATE TABLE IF NOT EXISTS owner_dm_state (
    owner_user_id     TEXT PRIMARY KEY,
    active_guild_id   TEXT,
    updated_at        TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS data_deletion_requests (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    user_id      TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'pending', -- pending | completed
    resolved_by  TEXT,
    resolved_at  TEXT,
    created_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS starboard_posts (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id            TEXT NOT NULL,
    original_message_id TEXT NOT NULL,
    original_channel_id TEXT NOT NULL,
    starboard_message_id TEXT,
    star_count          INTEGER NOT NULL DEFAULT 0,
    UNIQUE(original_message_id)
  );

  CREATE TABLE IF NOT EXISTS giveaways (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    channel_id   TEXT NOT NULL,
    message_id   TEXT,
    prize        TEXT NOT NULL,
    winner_count INTEGER NOT NULL DEFAULT 1,
    host_id      TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'active', -- active | ended
    ends_at      INTEGER NOT NULL, -- epoch ms
    created_at   TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_giveaways_active ON giveaways (status, ends_at);

  CREATE TABLE IF NOT EXISTS giveaway_entries (
    giveaway_id INTEGER NOT NULL,
    user_id     TEXT NOT NULL,
    PRIMARY KEY (giveaway_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS auto_responses (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    trigger    TEXT NOT NULL,
    response   TEXT NOT NULL,
    match_type TEXT NOT NULL DEFAULT 'contains', -- exact | contains
    created_by TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_auto_responses_guild ON auto_responses (guild_id);

  CREATE TABLE IF NOT EXISTS polls (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    message_id TEXT,
    question   TEXT NOT NULL,
    options    TEXT NOT NULL, -- JSON array of strings
    host_id    TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'active', -- active | closed
    ends_at    INTEGER, -- epoch ms، NULL = بدون وقت انتهاء تلقائي
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_polls_active ON polls (status, ends_at);

  CREATE TABLE IF NOT EXISTS poll_votes (
    poll_id     INTEGER NOT NULL,
    user_id     TEXT NOT NULL,
    option_index INTEGER NOT NULL,
    PRIMARY KEY (poll_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS birthdays (
    user_id    TEXT NOT NULL,
    guild_id   TEXT NOT NULL,
    month      INTEGER NOT NULL, -- 1-12
    day        INTEGER NOT NULL, -- 1-31
    year       INTEGER,          -- اختياري (لحساب العمر)
    last_announced_year INTEGER, -- آخر سنة أُعلن فيها عيد ميلاده (يمنع التكرار بنفس اليوم)
    PRIMARY KEY (user_id, guild_id)
  );

  CREATE INDEX IF NOT EXISTS idx_birthdays_date ON birthdays (guild_id, month, day);

  CREATE TABLE IF NOT EXISTS temp_roles (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    role_id    TEXT NOT NULL,
    expires_at INTEGER NOT NULL, -- epoch ms
    granted_by TEXT,
    status     TEXT NOT NULL DEFAULT 'active', -- active | expired | revoked
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_temp_roles_active ON temp_roles (status, expires_at);

  CREATE TABLE IF NOT EXISTS temp_bans (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    expires_at INTEGER NOT NULL, -- epoch ms
    banned_by  TEXT,
    reason     TEXT,
    status     TEXT NOT NULL DEFAULT 'active',
    attempts   INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    ended_at   TEXT
  );

  CREATE TABLE IF NOT EXISTS mod_action_requests (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id        TEXT NOT NULL,
    actor_id        TEXT NOT NULL,
    action          TEXT NOT NULL,
    target_user_id  TEXT NOT NULL,
    reason          TEXT,
    duration_input  TEXT,
    delete_days     INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'pending',
    result_text     TEXT,
    case_number     INTEGER,
    created_at      TEXT DEFAULT (datetime('now','localtime')),
    claimed_at      TEXT,
    processed_at    TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_mod_action_requests_status ON mod_action_requests (status, id);
  CREATE INDEX IF NOT EXISTS idx_mod_action_requests_guild ON mod_action_requests (guild_id, id);

  CREATE TABLE IF NOT EXISTS ticket_action_requests (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    actor_id     TEXT NOT NULL,
    ticket_id    INTEGER NOT NULL,
    action       TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'pending',
    result_text  TEXT,
    created_at   TEXT DEFAULT (datetime('now','localtime')),
    claimed_at   TEXT,
    processed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_ticket_action_requests_status ON ticket_action_requests (status, id);
  CREATE INDEX IF NOT EXISTS idx_ticket_action_requests_guild ON ticket_action_requests (guild_id, ticket_id, id);

  CREATE TABLE IF NOT EXISTS weekly_digest_log (
    guild_id TEXT NOT NULL,
    week_key TEXT NOT NULL, -- تاريخ بداية الأسبوع (الاثنين) YYYY-MM-DD
    sent_at  TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (guild_id, week_key)
  );

  CREATE INDEX IF NOT EXISTS idx_temp_bans_active ON temp_bans (status, expires_at);
  CREATE INDEX IF NOT EXISTS idx_temp_bans_user ON temp_bans (guild_id, user_id, status);

  CREATE TABLE IF NOT EXISTS level_roles (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    points_required INTEGER NOT NULL,
    role_id  TEXT NOT NULL,
    UNIQUE(guild_id, role_id)
  );

  CREATE INDEX IF NOT EXISTS idx_level_roles_guild ON level_roles (guild_id, points_required);
`);

(function migrateGuildSettingsColumns() {
  const existingCols = db.prepare('PRAGMA table_info(guild_settings)').all().map(c => c.name);
  const wanted = {
    mod_log_channel_id: 'TEXT',
    text_commands_enabled: 'INTEGER',
    text_command_prefix: 'TEXT',
    invite_tracking_enabled: 'INTEGER',
    suggestion_cooldown_seconds: 'INTEGER',
    audit_log_channel_id: 'TEXT',
    audit_log_events: 'TEXT',
    antiraid_enabled: 'INTEGER',
    antiraid_join_threshold: 'INTEGER',
    antiraid_window_seconds: 'INTEGER',
    antiraid_min_account_age_hours: 'INTEGER',
    antiraid_action: 'TEXT',
    maintenance_mode: 'INTEGER',
    maintenance_message: 'TEXT',
  };
  for (const [col, type] of Object.entries(wanted)) {
    if (!existingCols.includes(col)) {
      db.exec(`ALTER TABLE guild_settings ADD COLUMN ${col} ${type}`);
    }
  }
})();

(() => {
  const cols = db.prepare('PRAGMA table_info(guild_bot_profiles)').all().map(c => c.name);
  const additions = { accent_color: 'TEXT', embed_footer: 'TEXT', welcome_style: 'TEXT' };
  for (const [column, type] of Object.entries(additions)) {
    if (!cols.includes(column)) db.exec(`ALTER TABLE guild_bot_profiles ADD COLUMN ${column} ${type}`);
  }
})();

(() => {
  const cols = db.prepare('PRAGMA table_info(bot_profile_requests)').all().map(c => c.name);
  if (!cols.includes('error_message')) db.exec('ALTER TABLE bot_profile_requests ADD COLUMN error_message TEXT');
})();

(function migrateUserSettingsBotLanguage() {
  const cols = db.prepare('PRAGMA table_info(user_settings)').all().map(c => c.name);
  if (!cols.includes('bot_language')) db.exec('ALTER TABLE user_settings ADD COLUMN bot_language TEXT');
})();

(function migrateSuggestionsColumns() {
  const existingCols = db.prepare('PRAGMA table_info(suggestions)').all().map(c => c.name);
  if (!existingCols.includes('thread_id')) {
    db.exec('ALTER TABLE suggestions ADD COLUMN thread_id TEXT');
  }
})();

(function migrateAutomodCustomColumns() {
  const automodCols = db.prepare('PRAGMA table_info(automod_custom_rules)').all().map(c => c.name);
  if (!automodCols.includes('hit_count')) db.exec('ALTER TABLE automod_custom_rules ADD COLUMN hit_count INTEGER NOT NULL DEFAULT 0');
  if (!automodCols.includes('last_hit_at')) db.exec('ALTER TABLE automod_custom_rules ADD COLUMN last_hit_at TEXT');
})();

(function migrateTicketsColumns() {
  const existingCols = db.prepare('PRAGMA table_info(tickets)').all().map(c => c.name);
  if (!existingCols.includes('department_id')) {
    db.exec('ALTER TABLE tickets ADD COLUMN department_id INTEGER');
  }
  if (!existingCols.includes('last_activity_at')) {
    db.exec('ALTER TABLE tickets ADD COLUMN last_activity_at TEXT');
  }
  if (!existingCols.includes('inactivity_warned_at')) {
    db.exec('ALTER TABLE tickets ADD COLUMN inactivity_warned_at TEXT');
  }
  if (!existingCols.includes('priority')) {
    db.exec("ALTER TABLE tickets ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal'");
  }
  if (!existingCols.includes('first_response_at')) {
    db.exec('ALTER TABLE tickets ADD COLUMN first_response_at TEXT');
  }
  if (!existingCols.includes('reopened_at')) {
    db.exec('ALTER TABLE tickets ADD COLUMN reopened_at TEXT');
  }
  if (!existingCols.includes('reopen_count')) {
    db.exec('ALTER TABLE tickets ADD COLUMN reopen_count INTEGER NOT NULL DEFAULT 0');
  }
  if (!existingCols.includes('claim_points_awarded')) {
    db.exec('ALTER TABLE tickets ADD COLUMN claim_points_awarded INTEGER NOT NULL DEFAULT 0');
    db.exec("UPDATE tickets SET claim_points_awarded = 1 WHERE status = 'closed' AND claimed_by IS NOT NULL");
  }
  if (!existingCols.includes('sla_breach_notified_at')) {
    db.exec('ALTER TABLE tickets ADD COLUMN sla_breach_notified_at TEXT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_tickets_channel ON tickets (channel_id)');
})();

(function migrateIntegrationHealthColumns() {
  const HEALTH_COLUMNS = {
    last_checked_at:      'TEXT',
    last_success_at:      'TEXT',
    last_error:           'TEXT',
    last_error_at:        'TEXT',
    consecutive_failures: 'INTEGER NOT NULL DEFAULT 0',
    total_checks:         'INTEGER NOT NULL DEFAULT 0',
    total_failures:       'INTEGER NOT NULL DEFAULT 0',
  };
  for (const table of ['rss_feeds', 'stream_watchers', 'webhook_relays']) {
    const existingCols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
    for (const [col, type] of Object.entries(HEALTH_COLUMNS)) {
      if (!existingCols.includes(col)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
      }
    }
  }
})();

(function migrateGuildScopedTables() {
  const legacyGuildId = process.env.GUILD_ID || process.env.DISCORD_GUILD_ID || '';

  const csCols = db.prepare('PRAGMA table_info(command_settings)').all().map(c => c.name);
  if (csCols.length > 0 && !csCols.includes('guild_id')) {
    db.exec(`
      CREATE TABLE command_settings_new (
        command_name        TEXT NOT NULL,
        guild_id             TEXT NOT NULL DEFAULT '',
        enabled              INTEGER NOT NULL DEFAULT 1,
        allowed_channel_ids  TEXT NOT NULL DEFAULT '[]',
        allowed_role_ids     TEXT NOT NULL DEFAULT '[]',
        cooldown_seconds     INTEGER NOT NULL DEFAULT 3,
        updated_at           TEXT DEFAULT (datetime('now','localtime')),
        PRIMARY KEY (command_name, guild_id)
      );
    `);
    db.prepare(`
      INSERT INTO command_settings_new (command_name, guild_id, enabled, allowed_channel_ids, allowed_role_ids, cooldown_seconds, updated_at)
      SELECT command_name, ?, enabled, allowed_channel_ids, allowed_role_ids, cooldown_seconds, updated_at FROM command_settings
    `).run(legacyGuildId);
    db.exec('DROP TABLE command_settings');
    db.exec('ALTER TABLE command_settings_new RENAME TO command_settings');
  }

  const applyQuestionsCols = db.prepare('PRAGMA table_info(apply_questions)').all().map(c => c.name);
  if (applyQuestionsCols.length > 0 && !applyQuestionsCols.includes('guild_id')) {
    db.exec("ALTER TABLE apply_questions ADD COLUMN guild_id TEXT DEFAULT ''");
    db.prepare('UPDATE apply_questions SET guild_id = ? WHERE guild_id = ?').run(legacyGuildId, '');
  }
})();

(function repairOrphanedEmptyGuildIdRows() {
  const realGuildId = process.env.GUILD_ID || process.env.DISCORD_GUILD_ID || '';
  if (!realGuildId) return;

  const orphanCmds = db.prepare("SELECT * FROM command_settings WHERE guild_id = ''").all();
  for (const row of orphanCmds) {
    const conflict = db.prepare('SELECT 1 FROM command_settings WHERE command_name = ? AND guild_id = ?')
      .get(row.command_name, realGuildId);
    if (conflict) continue;
    db.prepare('UPDATE command_settings SET guild_id = ? WHERE command_name = ? AND guild_id = ?')
      .run(realGuildId, row.command_name, '');
  }

  const orphanTypes = db.prepare("SELECT DISTINCT type FROM apply_questions WHERE guild_id = ''").all();
  for (const { type } of orphanTypes) {
    const conflict = db.prepare('SELECT 1 FROM apply_questions WHERE type = ? AND guild_id = ?').get(type, realGuildId);
    if (conflict) continue;
    db.prepare('UPDATE apply_questions SET guild_id = ? WHERE type = ? AND guild_id = ?')
      .run(realGuildId, type, '');
  }
})();

function _ensure(userId, guildId) {
  db.prepare('INSERT OR IGNORE INTO users (user_id, guild_id) VALUES (?, ?)').run(userId, guildId);
}

function getUser(userId, guildId) {
  _ensure(userId, guildId);
  return db.prepare('SELECT * FROM users WHERE user_id = ? AND guild_id = ?').get(userId, guildId);
}

function getLeaderboard(guildId, limit = null, offset = 0) {
  if (limit === null) {
    return db.prepare(`
      SELECT * FROM users WHERE guild_id = ? AND points > 0
      ORDER BY points DESC, message_count DESC
    `).all(guildId);
  }
  return db.prepare(`
    SELECT * FROM users WHERE guild_id = ? AND points > 0
    ORDER BY points DESC, message_count DESC LIMIT ? OFFSET ?
  `).all(guildId, limit, offset);
}

function getLeaderboardCount(guildId) {
  const row = db.prepare('SELECT COUNT(*) AS c FROM users WHERE guild_id = ? AND points > 0').get(guildId);
  return row ? row.c : 0;
}

function getUserRank(userId, guildId) {
  const row = db.prepare(`
    SELECT COUNT(*) + 1 AS rank FROM users
    WHERE guild_id = ? AND points > 0 AND points > (
      SELECT points FROM users WHERE user_id = ? AND guild_id = ?
    )
  `).get(guildId, userId, guildId);
  return row ? row.rank : 1;
}

function getAllUsers(guildId) {
  return db.prepare('SELECT * FROM users WHERE guild_id = ? AND points > 0 ORDER BY points DESC').all(guildId);
}

function getUsersPaginated(guildId, { limit = 25, offset = 0, search = '' } = {}) {
  if (search) {
    const like = `%${search}%`;
    return db.prepare(`
      SELECT * FROM users WHERE guild_id = ? AND points > 0 AND user_id LIKE ?
      ORDER BY points DESC LIMIT ? OFFSET ?
    `).all(guildId, like, limit, offset);
  }
  return db.prepare(`
    SELECT * FROM users WHERE guild_id = ? AND points > 0
    ORDER BY points DESC LIMIT ? OFFSET ?
  `).all(guildId, limit, offset);
}

function getUsersCount(guildId, search = '') {
  if (search) {
    const like = `%${search}%`;
    const row = db.prepare('SELECT COUNT(*) AS c FROM users WHERE guild_id = ? AND points > 0 AND user_id LIKE ?').get(guildId, like);
    return row ? row.c : 0;
  }
  const row = db.prepare('SELECT COUNT(*) AS c FROM users WHERE guild_id = ? AND points > 0').get(guildId);
  return row ? row.c : 0;
}

function logHistory(userId, guildId, delta, reason, byUserId = null) {
  db.prepare(`
    INSERT INTO point_history (user_id, guild_id, delta, reason, by_user_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(userId, guildId, delta, reason, byUserId);
}

function getHistory(userId, guildId, limit = 20) {
  return db.prepare(`
    SELECT * FROM point_history
    WHERE user_id = ? AND guild_id = ?
    ORDER BY id DESC LIMIT ?
  `).all(userId, guildId, limit);
}

function addPoints(userId, guildId, delta, reason = 'يدوي', byUserId = null) {
  _ensure(userId, guildId);
  db.prepare('UPDATE users SET points = MAX(0, points + ?) WHERE user_id = ? AND guild_id = ?').run(delta, userId, guildId);
  logHistory(userId, guildId, delta, reason, byUserId);
  return getUser(userId, guildId).points;
}

function setPoints(userId, guildId, value, reason = 'تعيين يدوي', byUserId = null) {
  _ensure(userId, guildId);
  const current = getUser(userId, guildId);
  const delta   = value - current.points;
  db.prepare('UPDATE users SET points = MAX(0, ?) WHERE user_id = ? AND guild_id = ?').run(value, userId, guildId);
  logHistory(userId, guildId, delta, reason, byUserId);
}

function resetUser(userId, guildId, byUserId = null) {
  _ensure(userId, guildId);
  const current = getUser(userId, guildId);
  logHistory(userId, guildId, -current.points, 'إعادة تعيين كاملة', byUserId);
  db.prepare('UPDATE users SET points = 0, message_count = 0, voice_minutes = 0 WHERE user_id = ? AND guild_id = ?').run(userId, guildId);
}

function logPromotion(userId, guildId, fromTier, toTier, action = 'promotion') {
  db.prepare(`
    INSERT INTO promotion_log (user_id, guild_id, from_tier, to_tier, action)
    VALUES (?, ?, ?, ?, ?)
  `).run(userId, guildId, fromTier, toTier, action);
}

function getPromotionLog(userId, guildId) {
  return db.prepare(`
    SELECT * FROM promotion_log WHERE user_id = ? AND guild_id = ?
    ORDER BY id DESC
  `).all(userId, guildId);
}

function getGuildPromotionLog(guildId, limit = 50) {
  return db.prepare(`
    SELECT * FROM promotion_log WHERE guild_id = ? ORDER BY id DESC LIMIT ?
  `).all(guildId, limit);
}

function getGuildPointHistory(guildId, limit = 50) {
  return db.prepare(`
    SELECT * FROM point_history WHERE guild_id = ? ORDER BY id DESC LIMIT ?
  `).all(guildId, limit);
}

function getRecentAntiNukeIncidents(guildId, limit = 50) {
  return db.prepare(`
    SELECT * FROM antinuke_incidents WHERE guild_id = ? ORDER BY id DESC LIMIT ?
  `).all(guildId, limit);
}

function createPromotionRequest(userId, guildId, fromTier, toTier, pointsAtRequest) {
  const result = db.prepare(`
    INSERT INTO promotion_requests (user_id, guild_id, from_tier, to_tier, points_at_request)
    VALUES (?, ?, ?, ?, ?)
  `).run(userId, guildId, fromTier, toTier, pointsAtRequest);
  return result.lastInsertRowid;
}

function setPromotionRequestMessage(requestId, messageId, channelId) {
  db.prepare(`
    UPDATE promotion_requests SET message_id = ?, channel_id = ? WHERE id = ?
  `).run(messageId, channelId, requestId);
}

function getPromotionRequest(requestId) {
  return db.prepare('SELECT * FROM promotion_requests WHERE id = ?').get(requestId);
}

function getPendingRequest(userId, guildId, toTier) {
  return db.prepare(`
    SELECT * FROM promotion_requests
    WHERE user_id = ? AND guild_id = ? AND to_tier = ? AND status = 'pending'
  `).get(userId, guildId, toTier);
}

function hasApprovedRequest(userId, guildId, toTier) {
  const row = db.prepare(`
    SELECT id FROM promotion_requests
    WHERE user_id = ? AND guild_id = ? AND to_tier = ? AND status = 'approved'
  `).get(userId, guildId, toTier);
  return !!row;
}

function approvePromotionRequest(requestId, approvedBy) {
  const result = db.prepare(`
    UPDATE promotion_requests
    SET status = 'approved', approved_by = ?, approved_at = datetime('now','localtime')
    WHERE id = ? AND status = 'pending'
  `).run(approvedBy, requestId);
  return result.changes === 1;
}

function claimPromotionRequest(requestId, approvedBy) {
  const result = db.prepare(`
    UPDATE promotion_requests
    SET status = 'approved', approved_by = ?, approved_at = datetime('now','localtime')
    WHERE id = ? AND status = 'pending'
  `).run(approvedBy, requestId);
  return result.changes === 1;
}

function getUserPromotionRequests(userId, guildId) {
  return db.prepare(`
    SELECT * FROM promotion_requests WHERE user_id = ? AND guild_id = ?
    ORDER BY id DESC
  `).all(userId, guildId);
}

function bumpDailyActivity(guildId, field, amount = 1) {
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const col = field === 'voice' ? 'voice_minutes' : 'message_count';
  db.prepare(`
    INSERT INTO daily_activity (guild_id, date, ${col}) VALUES (?, ?, ?)
    ON CONFLICT(guild_id, date) DO UPDATE SET ${col} = ${col} + excluded.${col}
  `).run(guildId, date, amount);
}

function getDailyActivity(guildId, days = 30) {
  return db.prepare(`
    SELECT * FROM daily_activity WHERE guild_id = ? AND date >= date('now', 'localtime', ?) ORDER BY date
  `).all(guildId, `-${days} days`);
}

function recordCommandUsage(guildId, commandName, userId, success, errorMessage, latencyMs) {
  db.prepare(`
    INSERT INTO command_usage_log (guild_id, command_name, user_id, success, error_message, latency_ms)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(guildId || null, commandName, userId, success ? 1 : 0, errorMessage ? String(errorMessage).slice(0, 500) : null, Math.max(0, Math.round(latencyMs) || 0));
}

function getCommandUsageStats(guildId, days = 30) {
  const rows = db.prepare(`
    SELECT
      command_name,
      COUNT(*) AS uses,
      SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) AS errors,
      AVG(latency_ms) AS avg_latency
    FROM command_usage_log
    WHERE guild_id = ? AND created_at >= datetime('now', ?)
    GROUP BY command_name
    ORDER BY uses DESC
  `).all(guildId, `-${days} days`);

  return rows.map((r) => ({
    command_name: r.command_name,
    uses: r.uses,
    errors: r.errors,
    errorRate: r.uses > 0 ? Math.round((r.errors / r.uses) * 1000) / 10 : 0, // نسبة مئوية بمنزلة عشرية وحدة
    avgLatencyMs: Math.round(r.avg_latency || 0),
  }));
}

/** آخر أخطاء أوامر فعلية (للمراجعة/تشخيص) */
function getRecentCommandErrors(guildId, limit = 20) {
  return db.prepare(`
    SELECT * FROM command_usage_log WHERE guild_id = ? AND success = 0 ORDER BY id DESC LIMIT ?
  `).all(guildId, limit);
}

function _parseCustomCommandRow(row) {
  if (!row) return row;
  return {
    ...row,
    allowed_channel_ids: JSON.parse(row.allowed_channel_ids || '[]'),
    allowed_role_ids: JSON.parse(row.allowed_role_ids || '[]'),
  };
}

function getCustomCommands(guildId) {
  return db.prepare('SELECT * FROM custom_commands WHERE guild_id = ? ORDER BY trigger_word').all(guildId).map(_parseCustomCommandRow);
}

function getCustomCommand(id, guildId) {
  return _parseCustomCommandRow(db.prepare('SELECT * FROM custom_commands WHERE id = ? AND guild_id = ?').get(id, guildId));
}

function getCustomCommandByTrigger(guildId, triggerWord) {
  return _parseCustomCommandRow(
    db.prepare('SELECT * FROM custom_commands WHERE guild_id = ? AND trigger_word = ?').get(guildId, String(triggerWord).toLowerCase()),
  );
}

function createCustomCommand(guildId, data) {
  try {
    const result = db.prepare(`
      INSERT INTO custom_commands (guild_id, trigger_word, response_type, response_text, embed_title, embed_description, embed_color, allowed_channel_ids, allowed_role_ids, enabled)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      guildId, String(data.trigger_word).toLowerCase().trim(), data.response_type || 'text',
      data.response_text || null, data.embed_title || null, data.embed_description || null, data.embed_color || '5865F2',
      JSON.stringify(data.allowed_channel_ids || []), JSON.stringify(data.allowed_role_ids || []),
      data.enabled ? 1 : 0,
    );
    return result.lastInsertRowid;
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) return { error: 'duplicate_trigger' };
    throw err;
  }
}

function updateCustomCommand(id, guildId, data) {
  const existing = getCustomCommand(id, guildId);
  if (!existing) return { error: 'not_found' };
  try {
    db.prepare(`
      UPDATE custom_commands SET
        trigger_word = ?, response_type = ?, response_text = ?, embed_title = ?, embed_description = ?,
        embed_color = ?, allowed_channel_ids = ?, allowed_role_ids = ?, enabled = ?
      WHERE id = ? AND guild_id = ?
    `).run(
      String(data.trigger_word).toLowerCase().trim(), data.response_type || 'text',
      data.response_text || null, data.embed_title || null, data.embed_description || null, data.embed_color || '5865F2',
      JSON.stringify(data.allowed_channel_ids || []), JSON.stringify(data.allowed_role_ids || []),
      data.enabled ? 1 : 0, id, guildId,
    );
    return true;
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) return { error: 'duplicate_trigger' };
    throw err;
  }
}

function deleteCustomCommand(id, guildId) {
  const result = db.prepare('DELETE FROM custom_commands WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function incrementCustomCommandUses(id) {
  db.prepare('UPDATE custom_commands SET uses_count = uses_count + 1 WHERE id = ?').run(id);
}

function recordMessage(userId, guildId, MESSAGES_PER_POINT) {
  const { calculateGainedPoints } = require('./bonusManager');

  _ensure(userId, guildId);
  const before   = db.prepare('SELECT message_count FROM users WHERE user_id = ? AND guild_id = ?').get(userId, guildId);
  const newCount = before.message_count + 1;
  const earned   = Math.floor(newCount / MESSAGES_PER_POINT) > Math.floor(before.message_count / MESSAGES_PER_POINT);
  const gained   = calculateGainedPoints(earned ? 1 : 0, guildId);

  db.prepare('UPDATE users SET message_count = ?, points = points + ? WHERE user_id = ? AND guild_id = ?')
    .run(newCount, gained.total, userId, guildId);
  bumpDailyActivity(guildId, 'message', 1);

  if (earned) logHistory(userId, guildId, gained.total, 'رسائل تلقائي');

  return earned;
}

function recordVoiceMinute(userId, guildId, VOICE_MINUTES_PER_POINT) {
  const { calculateGainedPoints } = require('./bonusManager');

  _ensure(userId, guildId);
  const before  = db.prepare('SELECT voice_minutes FROM users WHERE user_id = ? AND guild_id = ?').get(userId, guildId);
  const newMins = before.voice_minutes + 1;
  const earned  = Math.floor(newMins / VOICE_MINUTES_PER_POINT) > Math.floor(before.voice_minutes / VOICE_MINUTES_PER_POINT);
  const gained  = calculateGainedPoints(earned ? 1 : 0, guildId);

  db.prepare('UPDATE users SET voice_minutes = ?, points = points + ? WHERE user_id = ? AND guild_id = ?')
    .run(newMins, gained.total, userId, guildId);
  bumpDailyActivity(guildId, 'voice', 1);

  if (earned) logHistory(userId, guildId, gained.total, 'فويس تلقائي');

  return earned;
}

// دالة لحفظ بونص مجدول في قاعدة البيانات
function addScheduledBonus({ guildId, multiplier, startTimestamp, endTimestamp, activatedById }) {
  db.prepare(`
    INSERT INTO server_bonuses (guild_id, multiplier, start_timestamp, end_timestamp, activated_by_id, status)
    VALUES (?, ?, ?, ?, ?, 'pending')
  `).run(guildId, multiplier, startTimestamp, endTimestamp, activatedById);
}

function getPendingScheduledBonuses(now) {
  return db.prepare(`
    SELECT * FROM server_bonuses 
    WHERE start_timestamp <= ? AND status = 'pending'
    ORDER BY id ASC
  `).all(now);
}

function claimScheduledBonus(bonusId) {
  const result = db.prepare(`
    UPDATE server_bonuses 
    SET status = 'executed' 
    WHERE id = ? AND status = 'pending'
  `).run(bonusId);
  return result.changes > 0;
}

function getPendingApplication(userId, guildId) {
  return db.prepare(`
    SELECT * FROM applications
    WHERE user_id = ? AND guild_id = ? AND status = 'pending'
    ORDER BY id DESC LIMIT 1
  `).get(userId, guildId);
}

function createApplication(userId, guildId, type, answers) {
  const result = db.prepare(`
    INSERT INTO applications (user_id, guild_id, type, answers, status)
    VALUES (?, ?, ?, ?, 'pending')
  `).run(userId, guildId, type, JSON.stringify(answers));
  return result.lastInsertRowid;
}

function setApplicationLogMessage(applicationId, channelId, messageId) {
  db.prepare(`
    UPDATE applications SET log_channel_id = ?, log_message_id = ? WHERE id = ?
  `).run(channelId, messageId, applicationId);
}

function getPendingApplicationsByType(guildId, type) {
  return db.prepare(`
    SELECT * FROM applications WHERE guild_id = ? AND type = ? AND status = 'pending' ORDER BY id DESC
  `).all(guildId, type);
}

function getLatestPendingApplicationByType(userId, guildId, type) {
  return db.prepare(`
    SELECT * FROM applications
    WHERE user_id = ? AND guild_id = ? AND type = ? AND status = 'pending'
    ORDER BY id DESC LIMIT 1
  `).get(userId, guildId, type);
}

function resolveApplication(applicationId, status, reviewedBy, reason = null, guildId = null) {
  const result = guildId
    ? db.prepare(`
        UPDATE applications
        SET status = ?, reviewed_by = ?, reason = ?, reviewed_at = datetime('now','localtime')
        WHERE id = ? AND guild_id = ? AND status = 'pending'
      `).run(status, reviewedBy, reason, applicationId, guildId)
    : db.prepare(`
        UPDATE applications
        SET status = ?, reviewed_by = ?, reason = ?, reviewed_at = datetime('now','localtime')
        WHERE id = ? AND status = 'pending'
      `).run(status, reviewedBy, reason, applicationId);
  return result.changes === 1;
}

function getApplicationById(applicationId, guildId = null) {
  return guildId
    ? db.prepare('SELECT * FROM applications WHERE id = ? AND guild_id = ?').get(applicationId, guildId)
    : db.prepare('SELECT * FROM applications WHERE id = ?').get(applicationId);
}

function getUnpublishedAcceptedApplications(guildId) {
  return db.prepare(`
    SELECT * FROM applications
    WHERE guild_id = ? AND status = 'accepted' AND published = 0
    ORDER BY reviewed_at ASC
  `).all(guildId);
}

function markApplicationsPublished(applicationIds, guildId) {
  const stmt = db.prepare('UPDATE applications SET published = 1 WHERE id = ? AND guild_id = ?');
  const tx = db.transaction((ids) => { for (const id of ids) stmt.run(id, guildId); });
  tx(applicationIds);
}

function claimUnpublishedAcceptedApplications(guildId) {
  const claim = db.prepare("UPDATE applications SET published = 1 WHERE id = ? AND guild_id = ? AND status = 'accepted' AND published = 0");
  return db.transaction(() => getUnpublishedAcceptedApplications(guildId).filter((row) => claim.run(row.id, guildId).changes === 1))();
}

function releaseApplicationsClaim(applicationIds, guildId) {
  const stmt = db.prepare("UPDATE applications SET published = 0 WHERE id = ? AND guild_id = ? AND status = 'accepted' AND published = 1");
  db.transaction((ids) => { for (const id of ids) stmt.run(id, guildId); })(applicationIds);
}

function getLastRejectedApplication(userId, guildId, type) {
  return db.prepare(`
    SELECT * FROM applications
    WHERE user_id = ? AND guild_id = ? AND type = ? AND status = 'rejected'
    ORDER BY id DESC LIMIT 1
  `).get(userId, guildId, type);
}

function getApplySettings(guildId) {
  const row = db.prepare('SELECT * FROM apply_settings WHERE guild_id = ?').get(guildId);
  if (row) return row;
  return { guild_id: guildId, is_open: 1, panel_channel_id: null, panel_message_id: null };
}

function setApplyOpen(guildId, isOpen) {
  db.prepare(`
    INSERT INTO apply_settings (guild_id, is_open, updated_at)
    VALUES (?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET is_open = excluded.is_open, updated_at = excluded.updated_at
  `).run(guildId, isOpen ? 1 : 0);
}

function setApplyPanelRef(guildId, channelId, messageId) {
  db.prepare(`
    INSERT INTO apply_settings (guild_id, panel_channel_id, panel_message_id, updated_at)
    VALUES (?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET panel_channel_id = excluded.panel_channel_id,
      panel_message_id = excluded.panel_message_id, updated_at = excluded.updated_at
  `).run(guildId, channelId, messageId);
}

function isBlacklisted(userId, guildId) {
  return !!db.prepare('SELECT id FROM apply_blacklist WHERE user_id = ? AND guild_id = ?').get(userId, guildId);
}

function addToBlacklist(userId, guildId, reason, blockedBy) {
  db.prepare(`
    INSERT OR REPLACE INTO apply_blacklist (user_id, guild_id, reason, blocked_by)
    VALUES (?, ?, ?, ?)
  `).run(userId, guildId, reason, blockedBy);
}

function removeFromBlacklist(userId, guildId) {
  const result = db.prepare('DELETE FROM apply_blacklist WHERE user_id = ? AND guild_id = ?').run(userId, guildId);
  return result.changes > 0;
}

function getBlacklist(guildId) {
  return db.prepare('SELECT * FROM apply_blacklist WHERE guild_id = ? ORDER BY id DESC').all(guildId);
}

function setAbsence(userId, guildId, reason, endAt) {
  // ينهي أي غياب نشط سابق أولاً، ثم يسجل غياب جديد
  db.prepare('UPDATE staff_absence SET active = 0 WHERE user_id = ? AND guild_id = ? AND active = 1').run(userId, guildId);
  const result = db.prepare(`
    INSERT INTO staff_absence (user_id, guild_id, reason, end_at, active)
    VALUES (?, ?, ?, ?, 1)
  `).run(userId, guildId, reason, endAt);
  return result.lastInsertRowid;
}

function endAbsence(userId, guildId) {
  const result = db.prepare(`
    UPDATE staff_absence SET active = 0 WHERE user_id = ? AND guild_id = ? AND active = 1
  `).run(userId, guildId);
  return result.changes > 0;
}

function getActiveAbsence(userId, guildId) {
  return db.prepare(`
    SELECT * FROM staff_absence WHERE user_id = ? AND guild_id = ? AND active = 1
    ORDER BY id DESC LIMIT 1
  `).get(userId, guildId);
}

function getAllActiveAbsences(guildId) {
  return db.prepare(`
    SELECT * FROM staff_absence WHERE guild_id = ? AND active = 1 ORDER BY start_at ASC
  `).all(guildId);
}

function getDmPreference(userId, guildId) {
  const row = db.prepare('SELECT dm_enabled FROM user_settings WHERE user_id = ? AND guild_id = ?').get(userId, guildId);
  return row ? !!row.dm_enabled : true; // الافتراضي: مفعّل
}

function getUserBotLanguage(userId, guildId) {
  const row = db.prepare('SELECT bot_language FROM user_settings WHERE user_id = ? AND guild_id = ?').get(String(userId), String(guildId));
  return row?.bot_language || null;
}

function setUserBotLanguage(userId, guildId, code) {
  db.prepare(`
    INSERT INTO user_settings (user_id, guild_id, bot_language) VALUES (?, ?, ?)
    ON CONFLICT(user_id, guild_id) DO UPDATE SET bot_language = excluded.bot_language
  `).run(String(userId), String(guildId), code || null);
}

function setDmPreference(userId, guildId, enabled) {
  db.prepare(`
    INSERT INTO user_settings (user_id, guild_id, dm_enabled)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id, guild_id) DO UPDATE SET dm_enabled = excluded.dm_enabled
  `).run(userId, guildId, enabled ? 1 : 0);
}

function getActiveSeason(guildId) {
  return db.prepare(`SELECT * FROM seasons WHERE guild_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1`).get(guildId);
}

function startSeason(guildId, name) {
  const result = db.prepare(`
    INSERT INTO seasons (guild_id, name, status) VALUES (?, ?, 'active')
  `).run(guildId, name);
  return result.lastInsertRowid;
}

function endSeasonAndArchive(guildId, byUserId = null) {
  const tx = db.transaction(() => {
    const active = getActiveSeason(guildId);
    const seasonId = active ? active.id : startSeason(guildId, `Season ending ${new Date().toISOString().slice(0, 10)}`);

    const rows = db.prepare(`
      SELECT * FROM users WHERE guild_id = ? AND points > 0 ORDER BY points DESC, message_count DESC
    `).all(guildId);

    const insertArchive = db.prepare(`
      INSERT INTO season_archive (season_id, guild_id, user_id, points, message_count, voice_minutes, rank)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    rows.forEach((row, i) => {
      insertArchive.run(seasonId, guildId, row.user_id, row.points, row.message_count, row.voice_minutes, i + 1);
      logHistory(row.user_id, guildId, -row.points, `نهاية الموسم — أُرشفت ${row.points} نقطة`, byUserId);
    });

    db.prepare(`UPDATE seasons SET status = 'archived', ended_at = datetime('now','localtime') WHERE id = ?`).run(seasonId);
    db.prepare(`UPDATE users SET points = 0 WHERE guild_id = ?`).run(guildId);

    // يبدأ موسم جديد تلقائياً
    const newSeasonId = startSeason(guildId, `Season ${new Date().toISOString().slice(0, 10)}`);

    return { seasonId, archivedCount: rows.length, newSeasonId };
  });

  return tx();
}

function listSeasons(guildId) {
  return db.prepare(`SELECT * FROM seasons WHERE guild_id = ? ORDER BY id DESC`).all(guildId);
}

function getSeasonByName(guildId, name) {
  return db.prepare(`SELECT * FROM seasons WHERE guild_id = ? AND name = ? ORDER BY id DESC LIMIT 1`).get(guildId, name);
}

function getSeasonById(seasonId) {
  return db.prepare(`SELECT * FROM seasons WHERE id = ?`).get(seasonId);
}

function getSeasonArchive(seasonId, limit = null, offset = 0) {
  if (limit === null) {
    return db.prepare(`SELECT * FROM season_archive WHERE season_id = ? ORDER BY rank ASC`).all(seasonId);
  }
  return db.prepare(`SELECT * FROM season_archive WHERE season_id = ? ORDER BY rank ASC LIMIT ? OFFSET ?`).all(seasonId, limit, offset);
}

function getSeasonArchiveCount(seasonId) {
  const row = db.prepare(`SELECT COUNT(*) AS c FROM season_archive WHERE season_id = ?`).get(seasonId);
  return row ? row.c : 0;
}

function logAntiNukeIncident(guildId, executorId, actionType, targetId, response) {
  db.prepare(`
    INSERT INTO antinuke_incidents (guild_id, executor_id, action_type, target_id, response)
    VALUES (?, ?, ?, ?, ?)
  `).run(guildId, executorId, actionType, targetId, response);
}

function getCommandSettings(commandName, guildId) {
  const row = db.prepare('SELECT * FROM command_settings WHERE command_name = ? AND guild_id = ?').get(commandName, guildId);
  if (!row) return { command_name: commandName, guild_id: guildId, enabled: 1, allowed_channel_ids: [], allowed_role_ids: [], cooldown_seconds: 3 };
  return {
    ...row,
    allowed_channel_ids: JSON.parse(row.allowed_channel_ids || '[]'),
    allowed_role_ids: JSON.parse(row.allowed_role_ids || '[]'),
  };
}

function getAllCommandSettings(guildId) {
  const rows = db.prepare('SELECT * FROM command_settings WHERE guild_id = ?').all(guildId);
  return rows.map(r => ({
    ...r,
    allowed_channel_ids: JSON.parse(r.allowed_channel_ids || '[]'),
    allowed_role_ids: JSON.parse(r.allowed_role_ids || '[]'),
  }));
}

function setCommandEnabled(commandName, guildId, enabled) {
  db.prepare(`
    INSERT INTO command_settings (command_name, guild_id, enabled, updated_at)
    VALUES (?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(command_name, guild_id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at
  `).run(commandName, guildId, enabled ? 1 : 0);
}

function setCommandRestrictions(commandName, guildId, channelIds, roleIds) {
  db.prepare(`
    INSERT INTO command_settings (command_name, guild_id, allowed_channel_ids, allowed_role_ids, updated_at)
    VALUES (?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(command_name, guild_id) DO UPDATE SET allowed_channel_ids = excluded.allowed_channel_ids,
      allowed_role_ids = excluded.allowed_role_ids, updated_at = excluded.updated_at
  `).run(commandName, guildId, JSON.stringify(channelIds || []), JSON.stringify(roleIds || []));
}

function setCommandCooldown(commandName, guildId, seconds) {
  const safeSeconds = Math.max(0, Math.min(3600, parseInt(seconds, 10) || 0));
  db.prepare(`
    INSERT INTO command_settings (command_name, guild_id, cooldown_seconds, updated_at)
    VALUES (?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(command_name, guild_id) DO UPDATE SET cooldown_seconds = excluded.cooldown_seconds, updated_at = excluded.updated_at
  `).run(commandName, guildId, safeSeconds);
}

function resetCommandSettings(commandName, guildId) {
  db.prepare(`
    INSERT INTO command_settings (command_name, guild_id, enabled, allowed_channel_ids, allowed_role_ids, cooldown_seconds, updated_at)
    VALUES (?, ?, 1, '[]', '[]', 3, datetime('now','localtime'))
    ON CONFLICT(command_name, guild_id) DO UPDATE SET enabled = 1, allowed_channel_ids = '[]', allowed_role_ids = '[]',
      cooldown_seconds = 3, updated_at = excluded.updated_at
  `).run(commandName, guildId);
}

function bulkUpdateCommandSettings(names, guildId, action) {
  const tx = db.transaction(() => {
    for (const n of names) {
      if (action === 'reset') resetCommandSettings(n, guildId);
      else setCommandEnabled(n, guildId, action === 'enable');
    }
    return names.length;
  });
  return tx();
}

function getApplyQuestions(type, guildId) {
  return db.prepare(`
    SELECT * FROM apply_questions WHERE type = ? AND guild_id = ? AND active = 1 ORDER BY position ASC
  `).all(type, guildId);
}

function getAllApplyQuestionsRaw(type, guildId) {
  return db.prepare(`SELECT * FROM apply_questions WHERE type = ? AND guild_id = ? ORDER BY position ASC`).all(type, guildId);
}

function replaceApplyQuestions(type, guildId, questions) {
  const tx = db.transaction((qs) => {
    db.prepare('DELETE FROM apply_questions WHERE type = ? AND guild_id = ?').run(type, guildId);
    const insert = db.prepare(`
      INSERT INTO apply_questions (type, guild_id, question_key, label, position, active)
      VALUES (?, ?, ?, ?, ?, 1)
    `);
    qs.forEach((q, i) => insert.run(type, guildId, q.question_key, q.label, i));
  });
  tx(questions);
}

const NOTIFICATION_LEVELS = new Set(['info', 'success', 'warning', 'error']);
function normalizeNotificationLevel(level) {
  const l = String(level || 'info').toLowerCase();
  if (l === 'warn') return 'warning';
  return NOTIFICATION_LEVELS.has(l) ? l : 'info';
}

function addNotification(guildId, userId, title, body, level = 'info') {
  const result = db.prepare(`
    INSERT INTO notifications (guild_id, user_id, title, body, level)
    VALUES (?, ?, ?, ?, ?)
  `).run(guildId, userId, title, body, normalizeNotificationLevel(level));
  return result.lastInsertRowid;
}

const NOTIFICATION_MIN_LEVELS = ['all', 'warning', 'error'];
const NOTIFICATION_DM_DIGESTS = ['off', 'daily'];
const LEVELS_AT_LEAST = { all: null, warning: ['warning', 'error'], error: ['error'] };

function getNotificationPrefs(userId, guildId, nowMs = Date.now()) {
  const r = db.prepare('SELECT min_level, muted_until, dm_digest FROM notification_prefs WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
  const min_level = r && NOTIFICATION_MIN_LEVELS.includes(r.min_level) ? r.min_level : 'all';
  const until = r?.muted_until ? Date.parse(r.muted_until) : NaN;
  return { min_level, muted_until: r?.muted_until || null, muted: Number.isFinite(until) && until > nowMs, dm_digest: r?.dm_digest === 'daily' ? 'daily' : 'off' };
}

function setNotificationPrefs(userId, guildId, { minLevel, muteMinutes, dmDigest }, nowMs = Date.now()) {
  if (dmDigest !== undefined && !NOTIFICATION_DM_DIGESTS.includes(dmDigest)) throw new Error('invalid dm_digest');
  if (!NOTIFICATION_MIN_LEVELS.includes(minLevel)) throw new Error('invalid min_level');
  if (!Number.isInteger(muteMinutes) || muteMinutes < 0 || muteMinutes > 10080) throw new Error('invalid mute');
  const until = muteMinutes > 0 ? new Date(nowMs + muteMinutes * 60000).toISOString() : null;
  db.prepare(`
    INSERT INTO notification_prefs (guild_id, user_id, min_level, muted_until, dm_digest) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET min_level = excluded.min_level, muted_until = excluded.muted_until,
      dm_digest = COALESCE(?, notification_prefs.dm_digest), updated_at = datetime('now','localtime')
  `).run(guildId, userId, minLevel, until, dmDigest || 'off', dmDigest ?? null);
}

/** مشتركو ملخص DM الذين حان موعدهم (23 ساعة منذ آخر ملخص). */
function getNotificationDigestDue(nowMs = Date.now(), limit = 200) {
  return db.prepare("SELECT guild_id, user_id FROM notification_prefs WHERE dm_digest = 'daily' AND (last_digest_ms IS NULL OR last_digest_ms <= ?) ORDER BY guild_id, user_id LIMIT ?")
    .all(nowMs - 23 * 3600 * 1000, limit);
}
function claimNotificationDigest(userId, guildId, nowMs = Date.now()) {
  return db.prepare("UPDATE notification_prefs SET last_digest_ms = ? WHERE guild_id = ? AND user_id = ? AND dm_digest = 'daily' AND (last_digest_ms IS NULL OR last_digest_ms <= ?)")
    .run(nowMs, guildId, userId, nowMs - 23 * 3600 * 1000).changes === 1;
}

function getNotifications(userId, guildId, limit = 30, opts = {}) {
  const where = [];
  const params = [userId, guildId, userId];
  if (opts.level && NOTIFICATION_LEVELS.has(opts.level)) { where.push('n.level = ?'); params.push(opts.level); }
  const atLeast = LEVELS_AT_LEAST[opts.minLevel];
  if (atLeast) { where.push(`n.level IN (${atLeast.map(() => '?').join(',')})`); params.push(...atLeast); }
  if (Number.isInteger(opts.beforeId)) { where.push('n.id < ?'); params.push(opts.beforeId); }
  const readExpr = `CASE WHEN n.user_id IS NULL THEN (CASE WHEN n.is_read = 1 OR r.user_id IS NOT NULL THEN 1 ELSE 0 END) ELSE n.is_read END`;
  if (opts.unreadOnly) where.push(`${readExpr} = 0`);
  params.push(limit);
  return db.prepare(`
    SELECT n.id, n.guild_id, n.user_id, n.title, n.body, n.level, n.created_at, ${readExpr} AS is_read
    FROM notifications n
    LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = ?
    WHERE n.guild_id = ? AND (n.user_id = ? OR n.user_id IS NULL)${where.length ? ' AND ' + where.join(' AND ') : ''}
    ORDER BY n.id DESC LIMIT ?
  `).all(...params);
}

function getUnreadNotificationCount(userId, guildId, opts = {}) {
  const atLeast = LEVELS_AT_LEAST[opts.minLevel];
  const row = db.prepare(`
    SELECT COUNT(*) AS c FROM notifications n
    LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = ?
    WHERE n.guild_id = ? AND n.is_read = 0
      AND (n.user_id = ? OR (n.user_id IS NULL AND r.user_id IS NULL))${atLeast ? ` AND n.level IN (${atLeast.map(() => '?').join(',')})` : ''}
  `).get(userId, guildId, userId, ...(atLeast || []));
  return row ? row.c : 0;
}

function markNotificationsRead(userId, guildId) {
  const tx = db.transaction(() => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
    db.prepare(`
      INSERT OR IGNORE INTO notification_reads (notification_id, user_id)
      SELECT id, ? FROM notifications WHERE guild_id = ? AND user_id IS NULL AND is_read = 0
    `).run(userId, guildId);
  });
  tx();
}

function mapRule(r) {
  if (!r) return r;
  let trigger_config = {}, actions = [];
  try { trigger_config = JSON.parse(r.trigger_config) || {}; } catch { }
  try { actions = JSON.parse(r.actions) || []; } catch { }
  return { ...r, active: !!r.active, trigger_config, actions };
}
function getAutomationRules(guildId) {
  return db.prepare('SELECT * FROM automation_rules WHERE guild_id = ? ORDER BY id DESC').all(guildId).map(mapRule);
}
function getActiveAutomationRules(guildId, triggerType) {
  return db.prepare('SELECT * FROM automation_rules WHERE guild_id = ? AND trigger_type = ? AND active = 1 ORDER BY id').all(guildId, triggerType).map(mapRule);
}
function getAutomationRule(guildId, id) {
  return mapRule(db.prepare('SELECT * FROM automation_rules WHERE guild_id = ? AND id = ?').get(guildId, id));
}
function countAutomationRules(guildId, onlyActive = false) {
  return db.prepare(`SELECT COUNT(*) c FROM automation_rules WHERE guild_id = ?${onlyActive ? ' AND active = 1' : ''}`).get(guildId).c;
}
function createAutomationRule(guildId, r, createdBy) {
  return db.prepare(`
    INSERT INTO automation_rules (guild_id, name, trigger_type, trigger_config, actions, cooldown_seconds, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(guildId, r.name, r.trigger_type, JSON.stringify(r.trigger_config || {}), JSON.stringify(r.actions || []), r.cooldown_seconds, createdBy || null).lastInsertRowid;
}
function updateAutomationRule(guildId, id, r) {
  return db.prepare(`
    UPDATE automation_rules SET name = ?, trigger_type = ?, trigger_config = ?, actions = ?, cooldown_seconds = ?, updated_at = datetime('now','localtime')
    WHERE guild_id = ? AND id = ?
  `).run(r.name, r.trigger_type, JSON.stringify(r.trigger_config || {}), JSON.stringify(r.actions || []), r.cooldown_seconds, guildId, id).changes > 0;
}
function setAutomationRuleActive(guildId, id, active) {
  return db.transaction(() => {
    const ok = db.prepare("UPDATE automation_rules SET active = ?, updated_at = datetime('now','localtime') WHERE guild_id = ? AND id = ?").run(active ? 1 : 0, guildId, id).changes > 0;
    if (ok && !active) {
      db.prepare("UPDATE automation_delayed SET status='cancelled', detail='rule_disabled', finished_at=datetime('now','localtime') WHERE guild_id = ? AND rule_id = ? AND status='pending'").run(guildId, id);
    }
    return ok;
  })();
}

const AUTOMATION_DELAYED_MAX_PENDING = 500; // لكل سيرفر
function enqueueAutomationDelayed(guildId, ruleId, userId, action, runAtMs) {
  const r = db.prepare(`
    INSERT INTO automation_delayed (guild_id, rule_id, user_id, action, run_at_ms)
    SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM automation_delayed WHERE guild_id = ? AND status = 'pending') < ?
  `).run(guildId, ruleId, userId, JSON.stringify(action), runAtMs, guildId, AUTOMATION_DELAYED_MAX_PENDING);
  return r.changes === 1 ? Number(r.lastInsertRowid) : null;
}
function claimDueAutomationDelayed(nowMs = Date.now(), limit = 50) {
  return db.prepare(`
    UPDATE automation_delayed SET status = 'running', claimed_at_ms = ?
    WHERE id IN (SELECT id FROM automation_delayed WHERE status = 'pending' AND run_at_ms <= ? ORDER BY run_at_ms, id LIMIT ?)
      AND status = 'pending'
    RETURNING *
  `).all(nowMs, nowMs, limit);
}
function finishAutomationDelayed(id, status, detail) {
  return db.prepare("UPDATE automation_delayed SET status = ?, detail = ?, finished_at = datetime('now','localtime') WHERE id = ? AND status = 'running'")
    .run(status, detail ? String(detail).slice(0, 300) : null, id).changes > 0;
}
function releaseAutomationDelayed(id) {
  return db.prepare("UPDATE automation_delayed SET status = 'pending', claimed_at_ms = NULL WHERE id = ? AND status = 'running'").run(id).changes > 0;
}
function recoverStaleAutomationDelayed(nowMs = Date.now(), staleMs = 10 * 60 * 1000) {
  return db.prepare("UPDATE automation_delayed SET status='failed', detail='interrupted', finished_at=datetime('now','localtime') WHERE status='running' AND claimed_at_ms < ?").run(nowMs - staleMs).changes;
}
function getAutomationDelayedSummary(guildId, limit = 20) {
  const counts = Object.fromEntries(db.prepare('SELECT status, COUNT(*) c FROM automation_delayed WHERE guild_id = ? GROUP BY status').all(guildId).map(r => [r.status, r.c]));
  const recent = db.prepare(`
    SELECT d.*, a.name AS rule_name FROM automation_delayed d LEFT JOIN automation_rules a ON a.id = d.rule_id AND a.guild_id = d.guild_id
    WHERE d.guild_id = ? ORDER BY d.id DESC LIMIT ?
  `).all(guildId, limit).map(r => { let t = null; try { t = JSON.parse(r.action).type; } catch { /* تالف */ } return { ...r, action_type: t }; });
  return { counts, recent };
}

const AUTOMATION_BUCKET_MS = 3600 * 1000;
function _budgetTake(guildId, ruleId, bucket, cap) {
  const r = db.prepare(`
    INSERT INTO automation_budget (guild_id, rule_id, bucket, count) VALUES (?, ?, ?, 1)
    ON CONFLICT(guild_id, rule_id, bucket) DO UPDATE SET count = count + 1 WHERE count < ?
  `).run(guildId, ruleId, bucket, cap);
  return r.changes === 1;
}
function claimAutomationBudget(guildId, ruleId, ruleCap, guildCap, nowMs = Date.now()) {
  const bucket = Math.floor(nowMs / AUTOMATION_BUCKET_MS);
  db.prepare('DELETE FROM automation_budget WHERE bucket < ?').run(bucket - 2);
  if (ruleCap <= 0 || guildCap <= 0) return 'rule_cap';
  if (!_budgetTake(guildId, 0, bucket, guildCap)) return 'guild_cap';
  if (!_budgetTake(guildId, ruleId, bucket, ruleCap)) {
    db.prepare('UPDATE automation_budget SET count = count - 1 WHERE guild_id = ? AND rule_id = 0 AND bucket = ? AND count > 0').run(guildId, bucket); // نعيد حصة السيرفر
    return 'rule_cap';
  }
  return 'ok';
}
function getAutomationBudgetUsage(guildId, ruleId = 0, nowMs = Date.now()) {
  const bucket = Math.floor(nowMs / AUTOMATION_BUCKET_MS);
  const row = db.prepare('SELECT count FROM automation_budget WHERE guild_id = ? AND rule_id = ? AND bucket = ?').get(guildId, ruleId, bucket);
  return row ? row.count : 0;
}
/** هل آخر n تشغيلات للقاعدة كلها failed؟ (n كاملة مطلوبة) */
function lastAutomationRunsAllFailed(guildId, ruleId, n) {
  const rows = db.prepare('SELECT status FROM automation_runs WHERE guild_id = ? AND rule_id = ? ORDER BY id DESC LIMIT ?').all(guildId, ruleId, n);
  return rows.length === n && rows.every(r => r.status === 'failed');
}

function claimAutomationCooldown(ruleId, userId, cooldownMs, nowMs = Date.now()) {
  const r = db.prepare(`
    INSERT INTO automation_cooldowns (rule_id, user_id, last_run_ms) VALUES (?, ?, ?)
    ON CONFLICT(rule_id, user_id) DO UPDATE SET last_run_ms = excluded.last_run_ms WHERE automation_cooldowns.last_run_ms <= ?
  `).run(ruleId, userId, nowMs, nowMs - cooldownMs);
  return r.changes === 1;
}
function recordAutomationRun(ruleId, guildId, userId, status, detail) {
  db.prepare('INSERT INTO automation_runs (rule_id, guild_id, user_id, status, detail) VALUES (?, ?, ?, ?, ?)')
    .run(ruleId, guildId, userId || null, status, detail ? String(detail).slice(0, 500) : null);
  db.prepare("UPDATE automation_rules SET run_count = run_count + 1, last_run_at = datetime('now','localtime') WHERE id = ? AND guild_id = ?").run(ruleId, guildId);
}
function getAutomationRuns(guildId, limit = 30) {
  return db.prepare(`
    SELECT r.*, a.name AS rule_name FROM automation_runs r LEFT JOIN automation_rules a ON a.id = r.rule_id
    WHERE r.guild_id = ? ORDER BY r.id DESC LIMIT ?
  `).all(guildId, limit);
}

function parseRoleIds(raw) {
  try { const a = JSON.parse(raw); return Array.isArray(a) ? a.map(String) : []; } catch { return []; }
}
function mapApplyTypeRow(r) {
  return r && { ...r, active: !!r.active, role_ids: parseRoleIds(r.role_ids), approver_role_ids: parseRoleIds(r.approver_role_ids), cooldown_days: r.cooldown_days == null ? null : Number(r.cooldown_days) };
}
function getGuildApplyTypeRows(guildId) {
  return db.prepare('SELECT * FROM apply_types WHERE guild_id = ? ORDER BY position, id').all(guildId).map(mapApplyTypeRow);
}
function getGuildApplyTypeRow(guildId, typeKey) {
  return mapApplyTypeRow(db.prepare('SELECT * FROM apply_types WHERE guild_id = ? AND type_key = ?').get(guildId, typeKey));
}
function countGuildApplyTypes(guildId) {
  return db.prepare('SELECT COUNT(*) c FROM apply_types WHERE guild_id = ?').get(guildId).c;
}
function createGuildApplyType(guildId, t, createdBy) {
  const pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 p FROM apply_types WHERE guild_id = ?').get(guildId).p;
  const r = db.prepare(`
    INSERT OR IGNORE INTO apply_types (guild_id, type_key, label, button_label, modal_title, review_channel_id, role_ids, active, position, created_by, cooldown_days, approver_role_ids)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
  `).run(guildId, t.type_key, t.label, t.button_label, t.modal_title, t.review_channel_id || null, JSON.stringify(t.role_ids || []), pos, createdBy || null,
    t.cooldown_days == null ? null : t.cooldown_days, JSON.stringify(t.approver_role_ids || []));
  return r.changes > 0;
}
/** تعديل الحقول (المفتاح ثابت). مقيّد بـ guild_id. */
function updateGuildApplyType(guildId, typeKey, t) {
  const hasCd = Object.prototype.hasOwnProperty.call(t, 'cooldown_days');
  const hasAp = Object.prototype.hasOwnProperty.call(t, 'approver_role_ids');
  const extra = (hasCd ? ', cooldown_days = ?' : '') + (hasAp ? ', approver_role_ids = ?' : '');
  const params = [t.label, t.button_label, t.modal_title, t.review_channel_id || null, JSON.stringify(t.role_ids || [])];
  if (hasCd) params.push(t.cooldown_days == null ? null : t.cooldown_days);
  if (hasAp) params.push(JSON.stringify(t.approver_role_ids || []));
  params.push(guildId, typeKey);
  return db.prepare(`
    UPDATE apply_types SET label = ?, button_label = ?, modal_title = ?, review_channel_id = ?, role_ids = ?${extra}, updated_at = datetime('now','localtime')
    WHERE guild_id = ? AND type_key = ?
  `).run(...params).changes > 0;
}
function setGuildApplyTypeActive(guildId, typeKey, active) {
  return db.prepare("UPDATE apply_types SET active = ?, updated_at = datetime('now','localtime') WHERE guild_id = ? AND type_key = ?")
    .run(active ? 1 : 0, guildId, typeKey).changes > 0;
}

const NOTIFICATION_RETENTION_DAYS = 180;

function archiveOldNotifications(days = NOTIFICATION_RETENTION_DAYS, batchSize = 500, maxBatches = 20) {
  const d = Math.max(1, Math.floor(Number(days)) || NOTIFICATION_RETENTION_DAYS);
  const cutoff = `-${d} days`;
  let total = 0;
  const tx = db.transaction(() => {
    const ids = db.prepare(`
      SELECT id FROM notifications
      WHERE created_at < datetime('now','localtime', ?) AND (user_id IS NULL OR is_read = 1)
      ORDER BY id LIMIT ?
    `).all(cutoff, batchSize).map(r => r.id);
    if (!ids.length) return 0;
    const marks = ids.map(() => '?').join(',');
    db.prepare(`INSERT OR IGNORE INTO notifications_archive (id, guild_id, user_id, title, body, level, is_read, created_at)
                SELECT id, guild_id, user_id, title, body, level, is_read, created_at FROM notifications WHERE id IN (${marks})`).run(...ids);
    db.prepare(`INSERT OR IGNORE INTO notification_reads_archive (notification_id, user_id, read_at)
                SELECT notification_id, user_id, read_at FROM notification_reads WHERE notification_id IN (${marks})`).run(...ids);
    db.prepare(`DELETE FROM notification_reads WHERE notification_id IN (${marks})`).run(...ids);
    db.prepare(`DELETE FROM notifications WHERE id IN (${marks})`).run(...ids);
    return ids.length;
  });
  for (let i = 0; i < maxBatches; i++) {
    const n = tx();
    total += n;
    if (n < batchSize) break;
  }
  return total;
}

function addActivityFeedEntry(guildId, message, icon = '✨') {
  db.prepare('INSERT INTO activity_feed (guild_id, message, icon) VALUES (?, ?, ?)').run(guildId, message, icon);
}

function getRecentActivity(guildId, limit = 15) {
  return db.prepare('SELECT * FROM activity_feed WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

function getGuildSettings(guildId) {
  return db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?').get(guildId) || null;
}

function setGuildSettings(guildId, settings) {
  const existing = getGuildSettings(guildId) || {};

  function pick(key, isBool = false) {
    if (Object.prototype.hasOwnProperty.call(settings, key)) {
      const v = settings[key];
      return isBool ? (v ? 1 : 0) : (v === '' ? null : v);
    }
    return existing[key] !== undefined ? existing[key] : null;
  }

  db.prepare(`
    INSERT INTO guild_settings (
      guild_id, welcome_enabled, welcome_channel_id, welcome_message, welcome_dm_enabled,
      leave_enabled, leave_channel_id, leave_message, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET
      welcome_enabled = excluded.welcome_enabled,
      welcome_channel_id = excluded.welcome_channel_id,
      welcome_message = excluded.welcome_message,
      welcome_dm_enabled = excluded.welcome_dm_enabled,
      leave_enabled = excluded.leave_enabled,
      leave_channel_id = excluded.leave_channel_id,
      leave_message = excluded.leave_message,
      updated_at = excluded.updated_at
  `).run(
    guildId,
    pick('welcome_enabled', true),
    pick('welcome_channel_id'),
    pick('welcome_message'),
    pick('welcome_dm_enabled', true),
    pick('leave_enabled', true),
    pick('leave_channel_id'),
    pick('leave_message'),
  );
}

function hasAchievement(userId, guildId, key) {
  return !!db.prepare(`
    SELECT id FROM user_achievements WHERE user_id = ? AND guild_id = ? AND achievement_key = ?
  `).get(userId, guildId, key);
}

function awardAchievement(userId, guildId, key) {
  try {
    const result = db.prepare(`
      INSERT OR IGNORE INTO user_achievements (user_id, guild_id, achievement_key) VALUES (?, ?, ?)
    `).run(userId, guildId, key);
    return result.changes === 1;
  } catch {
    return false;
  }
}

function getUserAchievements(userId, guildId) {
  return db.prepare(`
    SELECT achievement_key, earned_at FROM user_achievements
    WHERE user_id = ? AND guild_id = ? ORDER BY earned_at ASC
  `).all(userId, guildId);
}

function getGuildAchievementCounts(guildId) {
  return db.prepare(`
    SELECT achievement_key, COUNT(*) AS c FROM user_achievements WHERE guild_id = ? GROUP BY achievement_key
  `).all(guildId);
}

function addReactionRole(guildId, channelId, messageId, emoji, roleId) {
  db.prepare(`
    INSERT OR REPLACE INTO reaction_roles (guild_id, channel_id, message_id, emoji, role_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(guildId, channelId, messageId, emoji, roleId);
}

function removeReactionRole(messageId, emoji, guildId) {
  const result = db.prepare('DELETE FROM reaction_roles WHERE message_id = ? AND emoji = ? AND guild_id = ?').run(messageId, emoji, guildId);
  return result.changes > 0;
}

function getReactionRole(messageId, emoji) {
  return db.prepare('SELECT * FROM reaction_roles WHERE message_id = ? AND emoji = ?').get(messageId, emoji);
}

function getReactionRolesForMessage(messageId) {
  return db.prepare('SELECT * FROM reaction_roles WHERE message_id = ?').all(messageId);
}

function getAllReactionRoles(guildId) {
  return db.prepare('SELECT * FROM reaction_roles WHERE guild_id = ? ORDER BY id DESC').all(guildId);
}

function createSuggestion(guildId, userId, content) {
  const result = db.prepare(`
    INSERT INTO suggestions (guild_id, user_id, content) VALUES (?, ?, ?)
  `).run(guildId, userId, content);
  return result.lastInsertRowid;
}

function setSuggestionMessage(id, channelId, messageId) {
  db.prepare('UPDATE suggestions SET channel_id = ?, message_id = ? WHERE id = ?').run(channelId, messageId, id);
}

function setSuggestionThread(id, threadId) {
  db.prepare('UPDATE suggestions SET thread_id = ? WHERE id = ?').run(threadId, id);
}

function getSuggestion(id, guildId = null) {
  return guildId
    ? db.prepare('SELECT * FROM suggestions WHERE id = ? AND guild_id = ?').get(id, guildId)
    : db.prepare('SELECT * FROM suggestions WHERE id = ?').get(id);
}

function voteSuggestion(suggestionId, userId, vote) {
  db.prepare(`
    INSERT INTO suggestion_votes (suggestion_id, user_id, vote) VALUES (?, ?, ?)
    ON CONFLICT(suggestion_id, user_id) DO UPDATE SET vote = excluded.vote
  `).run(suggestionId, userId, vote);
  return getSuggestionVoteCounts(suggestionId);
}

function getSuggestionVoteCounts(suggestionId) {
  const up = db.prepare(`SELECT COUNT(*) AS c FROM suggestion_votes WHERE suggestion_id = ? AND vote = 'up'`).get(suggestionId).c;
  const down = db.prepare(`SELECT COUNT(*) AS c FROM suggestion_votes WHERE suggestion_id = ? AND vote = 'down'`).get(suggestionId).c;
  return { up, down };
}

function setSuggestionStatus(id, status, reviewedBy, reason = null, fromStatuses = ['pending', 'considering'], guildId = null) {
  const placeholders = fromStatuses.map(() => '?').join(',');
  const result = guildId
    ? db.prepare(`
        UPDATE suggestions SET status = ?, reviewed_by = ?, review_reason = ?, reviewed_at = datetime('now','localtime')
        WHERE id = ? AND guild_id = ? AND status IN (${placeholders})
      `).run(status, reviewedBy, reason, id, guildId, ...fromStatuses)
    : db.prepare(`
        UPDATE suggestions SET status = ?, reviewed_by = ?, review_reason = ?, reviewed_at = datetime('now','localtime')
        WHERE id = ? AND status IN (${placeholders})
      `).run(status, reviewedBy, reason, id, ...fromStatuses);
  return result.changes === 1;
}

function resolveSuggestion(id, status, reviewedBy, reason = null) {
  return setSuggestionStatus(id, status, reviewedBy, reason, ['pending']);
}

function deleteSuggestion(id, guildId) {
  return db.transaction(() => {
    const result = db.prepare('DELETE FROM suggestions WHERE id = ? AND guild_id = ?').run(id, guildId);
    if (result.changes > 0) db.prepare('DELETE FROM suggestion_votes WHERE suggestion_id = ?').run(id);
    return result.changes > 0;
  })();
}

function getRecentSuggestions(guildId, limit = 20) {
  return db.prepare('SELECT * FROM suggestions WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

function getSuggestionsByStatus(guildId, status, limit = 50) {
  return db.prepare('SELECT * FROM suggestions WHERE guild_id = ? AND status = ? ORDER BY id DESC LIMIT ?').all(guildId, status, limit);
}

function getLastSuggestionTime(guildId, userId) {
  const row = db.prepare('SELECT created_at FROM suggestions WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1').get(guildId, userId);
  return row ? row.created_at : null;
}

function addCommandAlias(guildId, commandKey, alias) {
  const result = db.prepare(`
    INSERT OR IGNORE INTO command_aliases (guild_id, command_key, alias) VALUES (?, ?, ?)
  `).run(guildId, commandKey, alias.toLowerCase().trim());
  return result.lastInsertRowid;
}

function removeCommandAlias(id, guildId) {
  const result = db.prepare('DELETE FROM command_aliases WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function getCommandAliases(guildId) {
  return db.prepare('SELECT * FROM command_aliases WHERE guild_id = ? ORDER BY command_key, alias').all(guildId);
}

function getCommandAliasMap(guildId) {
  const rows = getCommandAliases(guildId);
  const map = {};
  for (const r of rows) map[r.alias] = r.command_key;
  return map;
}

function addTicketStaffMember(guildId, userId, addedBy) {
  db.prepare(`
    INSERT OR IGNORE INTO ticket_staff_members (guild_id, user_id, added_by) VALUES (?, ?, ?)
  `).run(guildId, userId, addedBy);
}

function removeTicketStaffMember(guildId, userId) {
  const result = db.prepare('DELETE FROM ticket_staff_members WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
  return result.changes > 0;
}

function getTicketStaffMembers(guildId) {
  return db.prepare('SELECT * FROM ticket_staff_members WHERE guild_id = ?').all(guildId);
}

function isTicketStaffMember(guildId, userId) {
  return !!db.prepare('SELECT 1 FROM ticket_staff_members WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
}

function countOpenTicketsForUser(userId, guildId) {
  return db.prepare("SELECT COUNT(*) AS c FROM tickets WHERE user_id = ? AND guild_id = ? AND status != 'closed'").get(userId, guildId).c;
}

const TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'];

function getTicketByChannel(channelId, guildId) {
  if (!channelId || !guildId) return undefined;
  return db.prepare("SELECT * FROM tickets WHERE channel_id = ? AND guild_id = ? AND channel_id != ''").get(String(channelId), guildId);
}

/** يضبط أولوية تذكرة غير مغلقة بنفس السيرفر. @returns {boolean} */
function setTicketPriority(ticketId, guildId, priority) {
  if (!TICKET_PRIORITIES.includes(priority)) return false;
  return db.prepare("UPDATE tickets SET priority = ? WHERE id = ? AND guild_id = ? AND status != 'closed'").run(priority, ticketId, guildId).changes === 1;
}

function markTicketFirstResponse(ticketId) {
  return db.prepare("UPDATE tickets SET first_response_at = datetime('now','localtime') WHERE id = ? AND status != 'closed' AND first_response_at IS NULL").run(ticketId).changes === 1;
}

function claimTicketPointsAward(ticketId) {
  return db.prepare('UPDATE tickets SET claim_points_awarded = 1 WHERE id = ? AND claim_points_awarded = 0').run(ticketId).changes === 1;
}

function reopenTicketClaim(ticketId, guildId, maxOpen = 1, windowDays = 7) {
  const limit = Math.max(1, Math.floor(Number(maxOpen)) || 1);
  const days = Math.floor(Number(windowDays));
  if (!Number.isFinite(days) || days <= 0) return null; // 0/تالف = إعادة الفتح معطّلة
  return db.transaction(() => {
    const before = db.prepare("SELECT * FROM tickets WHERE id = ? AND guild_id = ? AND status = 'closed'").get(ticketId, guildId);
    if (!before) return null;
    const result = db.prepare(`
      UPDATE tickets SET status = 'open', channel_id = '', closed_at = NULL, closed_by = NULL, claimed_by = NULL,
        last_activity_at = NULL, inactivity_warned_at = NULL, first_response_at = NULL, sla_breach_notified_at = NULL,
        reopened_at = datetime('now','localtime'), reopen_count = reopen_count + 1
      WHERE id = ? AND guild_id = ? AND status = 'closed'
        AND closed_at >= datetime('now','localtime', ?)
        AND (SELECT COUNT(*) FROM tickets WHERE guild_id = ? AND user_id = ? AND status != 'closed') < ?
    `).run(ticketId, guildId, `-${days} days`, guildId, before.user_id, limit);
    return result.changes === 1 ? before : null;
  })();
}

function revertReopenClaim(before) {
  return db.prepare(`
    UPDATE tickets SET status = 'closed', channel_id = ?, closed_at = ?, closed_by = ?, claimed_by = ?,
      last_activity_at = ?, inactivity_warned_at = ?, first_response_at = ?, sla_breach_notified_at = ?, reopened_at = ?, reopen_count = ?
    WHERE id = ? AND channel_id = '' AND status = 'open'
  `).run(before.channel_id, before.closed_at, before.closed_by, before.claimed_by,
    before.last_activity_at, before.inactivity_warned_at, before.first_response_at, before.sla_breach_notified_at, before.reopened_at, before.reopen_count, before.id).changes === 1;
}

function getTicketMetrics(guildId, days = 30, slaMinutes = 0) {
  const since = `-${Math.max(1, Math.floor(days))} days`;
  const START = "COALESCE(reopened_at, created_at)";
  const minutes = (a, b) => `((julianday(${a}) - julianday(${b})) * 1440.0)`;
  const base = `guild_id = ? AND channel_id != '' AND ${START} >= datetime('now','localtime', ?)`;
  const row = db.prepare(`
    SELECT COUNT(*) AS total,
      AVG(CASE WHEN first_response_at IS NOT NULL THEN ${minutes('first_response_at', START)} END) AS avgFirstResponse,
      AVG(CASE WHEN status = 'closed' AND closed_at IS NOT NULL THEN ${minutes('closed_at', START)} END) AS avgResolution,
      SUM(CASE WHEN first_response_at IS NULL AND status != 'closed' THEN 1 ELSE 0 END) AS awaitingFirstResponse
    FROM tickets WHERE ${base}
  `).get(guildId, since);
  const sla = Math.floor(Number(slaMinutes)) > 0 ? Math.floor(Number(slaMinutes)) : 0;
  const slaBreached = sla > 0 ? db.prepare(`
    SELECT COUNT(*) AS c FROM tickets WHERE ${base} AND (
      (first_response_at IS NOT NULL AND ${minutes('first_response_at', START)} > ?)
      OR (first_response_at IS NULL AND status != 'closed' AND ${minutes("datetime('now','localtime')", START)} > ?)
    )
  `).get(guildId, since, sla, sla).c : null;
  const round = (v) => (v === null || v === undefined ? null : Math.round(v * 10) / 10);
  const openByPriority = Object.fromEntries(TICKET_PRIORITIES.map((p) => [p, 0]));
  for (const r of db.prepare("SELECT priority, COUNT(*) AS c FROM tickets WHERE guild_id = ? AND status != 'closed' AND channel_id != '' GROUP BY priority").all(guildId)) {
    if (r.priority in openByPriority) openByPriority[r.priority] = r.c;
  }
  return {
    total: row.total, avgFirstResponse: round(row.avgFirstResponse), avgResolution: round(row.avgResolution),
    awaitingFirstResponse: row.awaitingFirstResponse || 0, slaBreached, slaMinutes: sla || null, openByPriority,
  };
}

function touchTicketActivity(channelId) {
  if (!channelId) return 0;
  return db.prepare(`
    UPDATE tickets SET last_activity_at = datetime('now','localtime'), inactivity_warned_at = NULL
    WHERE channel_id = ? AND status != 'closed'
  `).run(String(channelId)).changes;
}

function getTicketsInactiveSince(guildId, hours) {
  return db.prepare(`
    SELECT * FROM tickets
    WHERE guild_id = ? AND status != 'closed' AND channel_id != '' AND inactivity_warned_at IS NULL
      AND COALESCE(last_activity_at, created_at) <= datetime('now','localtime', ?)
  `).all(guildId, `-${Math.floor(hours)} hours`);
}

function claimInactivityWarning(ticketId) {
  return db.prepare(`
    UPDATE tickets SET inactivity_warned_at = datetime('now','localtime')
    WHERE id = ? AND status != 'closed' AND inactivity_warned_at IS NULL
  `).run(ticketId).changes === 1;
}

function releaseInactivityWarning(ticketId) {
  return db.prepare('UPDATE tickets SET inactivity_warned_at = NULL WHERE id = ? AND status != \'closed\'').run(ticketId).changes === 1;
}

function getTicketsDueForAutoClose(guildId, graceHours) {
  return db.prepare(`
    SELECT * FROM tickets
    WHERE guild_id = ? AND status != 'closed' AND channel_id != '' AND inactivity_warned_at IS NOT NULL
      AND inactivity_warned_at <= datetime('now','localtime', ?)
  `).all(guildId, `-${Math.floor(graceHours)} hours`);
}

function getTicketsBreachingSla(guildId, slaMinutes) {
  const target = Math.floor(Number(slaMinutes));
  if (!Number.isFinite(target) || target <= 0) return [];
  return db.prepare(`
    SELECT * FROM tickets
    WHERE guild_id = ? AND status != 'closed' AND channel_id != '' AND first_response_at IS NULL AND sla_breach_notified_at IS NULL
      AND COALESCE(reopened_at, created_at) <= datetime('now','localtime', ?)
  `).all(guildId, `-${target} minutes`);
}

function claimSlaBreachAlert(ticketId) {
  return db.prepare(`
    UPDATE tickets SET sla_breach_notified_at = datetime('now','localtime')
    WHERE id = ? AND status != 'closed' AND first_response_at IS NULL AND sla_breach_notified_at IS NULL
  `).run(ticketId).changes === 1;
}

function releaseSlaBreachAlert(ticketId) {
  return db.prepare("UPDATE tickets SET sla_breach_notified_at = NULL WHERE id = ? AND status != 'closed'").run(ticketId).changes === 1;
}

function getOpenTicketForUser(userId, guildId) {
  return db.prepare(`
    SELECT * FROM tickets WHERE user_id = ? AND guild_id = ? AND status != 'closed' ORDER BY id DESC LIMIT 1
  `).get(userId, guildId);
}

function createTicket(guildId, channelId, userId, subject) {
  const result = db.prepare(`
    INSERT INTO tickets (guild_id, channel_id, user_id, subject) VALUES (?, ?, ?, ?)
  `).run(guildId, channelId, userId, subject || null);
  return result.lastInsertRowid;
}


function reserveTicketSlot(guildId, userId, maxOpen = 1) {
  const limit = Math.max(1, Math.floor(Number(maxOpen)) || 1);
  return db.transaction(() => {
    db.prepare(`
      UPDATE tickets SET status = 'closed', closed_at = datetime('now','localtime')
      WHERE guild_id = ? AND user_id = ? AND status = 'open' AND channel_id = ''
        AND COALESCE(reopened_at, created_at) < datetime('now','localtime','-2 minutes')
    `).run(guildId, userId);
    const result = db.prepare(`
      INSERT INTO tickets (guild_id, channel_id, user_id)
      SELECT ?, '', ? WHERE (
        SELECT COUNT(*) FROM tickets WHERE guild_id = ? AND user_id = ? AND status != 'closed'
      ) < ?
    `).run(guildId, userId, guildId, userId, limit);
    return result.changes === 1 ? Number(result.lastInsertRowid) : null;
  })();
}

/** يربط الحجز بالروم الفعلي بعد إنشائه. */
function attachTicketChannel(ticketId, channelId) {
  return db.prepare("UPDATE tickets SET channel_id = ? WHERE id = ? AND channel_id = ''").run(channelId, ticketId).changes === 1;
}

function releaseTicketReservation(ticketId) {
  return db.prepare("DELETE FROM tickets WHERE id = ? AND channel_id = '' AND status = 'open'").run(ticketId).changes === 1;
}

function getTicketById(id) {
  return db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
}

function claimTicket(id, staffId) {
  const result = db.prepare(`UPDATE tickets SET status = 'claimed', claimed_by = ? WHERE id = ? AND status = 'open'`).run(staffId, id);
  return result.changes === 1;
}

function closeTicket(id, closedBy) {
  const result = db.prepare(`
    UPDATE tickets SET status = 'closed', closed_by = ?, closed_at = datetime('now','localtime')
    WHERE id = ? AND status != 'closed'
  `).run(closedBy, id);
  return result.changes === 1;
}

function getOwnerActiveGuild(ownerUserId) {
  const row = db.prepare('SELECT active_guild_id FROM owner_dm_state WHERE owner_user_id = ?').get(ownerUserId);
  return row?.active_guild_id || null;
}

function setOwnerActiveGuild(ownerUserId, guildId) {
  db.prepare(`
    INSERT INTO owner_dm_state (owner_user_id, active_guild_id, updated_at)
    VALUES (?, ?, datetime('now','localtime'))
    ON CONFLICT(owner_user_id) DO UPDATE SET active_guild_id = excluded.active_guild_id, updated_at = excluded.updated_at
  `).run(ownerUserId, guildId);
}

function createBotProfileRequest(ticketId, guildId, requestedBy, field, oldValue, newValue) {
  const result = db.prepare(`
    INSERT INTO bot_profile_requests (ticket_id, guild_id, requested_by, field, old_value, new_value)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(ticketId, guildId, requestedBy, field, oldValue || null, newValue);
  return result.lastInsertRowid;
}

function getBotProfileRequest(id) {
  return db.prepare('SELECT * FROM bot_profile_requests WHERE id = ?').get(id);
}

function getBotProfileRequestHistory(guildId, limit = 50) {
  return db.prepare('SELECT * FROM bot_profile_requests WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

function claimBotProfileRequest(id, resolvedBy) {
  const result = db.prepare(`
    UPDATE bot_profile_requests SET status = 'processing', resolved_by = ?, resolved_at = datetime('now','localtime')
    WHERE id = ? AND status = 'pending'
  `).run(resolvedBy, id);
  return result.changes === 1;
}

function rejectBotProfileRequest(id, resolvedBy) {
  const result = db.prepare(`
    UPDATE bot_profile_requests SET status = 'rejected', resolved_by = ?, resolved_at = datetime('now','localtime')
    WHERE id = ? AND status = 'pending'
  `).run(resolvedBy, id);
  return result.changes === 1;
}

function reclaimFailedBotProfileRequest(id) {
  const result = db.prepare(`
    UPDATE bot_profile_requests SET status = 'processing', error_message = NULL
    WHERE id = ? AND status = 'failed'
  `).run(id);
  return result.changes === 1;
}

function finalizeBotProfileRequest(id, success, errorMessage = null) {
  const result = db.prepare(`
    UPDATE bot_profile_requests SET status = ?, error_message = ?
    WHERE id = ? AND status = 'processing'
  `).run(success ? 'approved' : 'failed', success ? null : (errorMessage || 'خطأ غير معروف'), id);
  return result.changes === 1;
}

function resolveBotProfileRequest(id, status, resolvedBy) {
  const result = db.prepare(`
    UPDATE bot_profile_requests SET status = ?, resolved_by = ?, resolved_at = datetime('now','localtime')
    WHERE id = ? AND status = 'pending'
  `).run(status, resolvedBy, id);
  return result.changes === 1;
}

function getGuildBotProfile(guildId) {
  return db.prepare('SELECT * FROM guild_bot_profiles WHERE guild_id = ?').get(guildId) || null;
}

function setGuildBotProfile(guildId, field, value, updatedBy) {
  const allowed = {
    guild_name: 'display_name', guild_avatar: 'avatar_data', guild_banner: 'banner_data',
    guild_accent: 'accent_color', guild_footer: 'embed_footer', guild_welcome_style: 'welcome_style',
  };
  const column = allowed[field];
  if (!column) throw new Error('Unknown guild profile field');
  db.prepare(`INSERT INTO guild_bot_profiles (guild_id, ${column}, updated_by, updated_at)
    VALUES (?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET ${column} = excluded.${column}, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(guildId, value, updatedBy);
}

function recordJobSuccess(jobName) {
  db.prepare(`
    INSERT INTO job_health (job_name, last_success_at, consecutive_failures, total_runs, alert_sent)
    VALUES (?, datetime('now','localtime'), 0, 1, 0)
    ON CONFLICT(job_name) DO UPDATE SET
      last_success_at = excluded.last_success_at,
      consecutive_failures = 0,
      total_runs = total_runs + 1,
      alert_sent = 0
  `).run(jobName);
}

function recordJobFailure(jobName, errorMessage) {
  db.prepare(`
    INSERT INTO job_health (job_name, last_failure_at, last_error, consecutive_failures, total_runs, total_failures)
    VALUES (?, datetime('now','localtime'), ?, 1, 1, 1)
    ON CONFLICT(job_name) DO UPDATE SET
      last_failure_at = excluded.last_failure_at,
      last_error = excluded.last_error,
      consecutive_failures = consecutive_failures + 1,
      total_runs = total_runs + 1,
      total_failures = total_failures + 1
  `).run(jobName, String(errorMessage).slice(0, 500));
  return db.prepare('SELECT consecutive_failures FROM job_health WHERE job_name = ?').get(jobName).consecutive_failures;
}

function markJobAlertSent(jobName) {
  const result = db.prepare(`UPDATE job_health SET alert_sent = 1 WHERE job_name = ? AND alert_sent = 0`).run(jobName);
  return result.changes === 1;
}

function getAllJobHealth() {
  return db.prepare('SELECT * FROM job_health ORDER BY job_name ASC').all();
}

function queueDashboardNotification(guildId, eventType, title, body = null, level = 'info', linkUrl = null) {
  db.prepare(`
    INSERT INTO notification_queue (guild_id, event_type, title, body, level)
    VALUES (?, ?, ?, ?, ?)
  `).run(guildId, eventType, title, body, level);
  db.prepare(`
    INSERT INTO dashboard_inbox (guild_id, event_type, title, body, level, link_url)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(guildId, eventType, title, body, level, linkUrl);
}

function drainDashboardNotifications() {
  const rows = db.prepare('SELECT * FROM notification_queue ORDER BY id ASC').all();
  if (rows.length > 0) {
    db.prepare('DELETE FROM notification_queue WHERE id <= ?').run(rows[rows.length - 1].id);
  }
  return rows;
}

function getInboxItems(guildId, { unreadOnly = false, limit = 50 } = {}) {
  if (unreadOnly) {
    return db.prepare('SELECT * FROM dashboard_inbox WHERE guild_id = ? AND read = 0 ORDER BY id DESC LIMIT ?').all(guildId, limit);
  }
  return db.prepare('SELECT * FROM dashboard_inbox WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

function markInboxItemRead(id, guildId) {
  const result = db.prepare('UPDATE dashboard_inbox SET read = 1 WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function markAllInboxRead(guildId) {
  const result = db.prepare('UPDATE dashboard_inbox SET read = 1 WHERE guild_id = ? AND read = 0').run(guildId);
  return result.changes;
}

function getPendingActionItems(guildId) {
  const items = [];
  const branding = db.prepare(`SELECT COUNT(*) AS c FROM bot_profile_requests WHERE guild_id = ? AND status IN ('pending','failed')`).get(guildId).c;
  if (branding > 0) items.push({ category: 'branding', count: branding, label: 'طلبات هوية بروفايل معلّقة', link: '/admin/bot-profile' });

  const deletion = db.prepare(`SELECT COUNT(*) AS c FROM data_deletion_requests WHERE guild_id = ? AND status = 'pending'`).get(guildId).c;
  if (deletion > 0) items.push({ category: 'deletion', count: deletion, label: 'طلبات حذف بيانات معلّقة', link: '/admin/data-requests' });

  const applications = db.prepare(`SELECT COUNT(*) AS c FROM applications WHERE guild_id = ? AND status = 'pending'`).get(guildId).c;
  if (applications > 0) items.push({ category: 'applications', count: applications, label: 'تقديمات بانتظار المراجعة', link: '/admin/applications' });

  return items;
}

function getInboxUnreadCount(guildId) {
  const unreadEvents = db.prepare('SELECT COUNT(*) AS c FROM dashboard_inbox WHERE guild_id = ? AND read = 0').get(guildId).c;
  const pendingActions = getPendingActionItems(guildId).reduce((sum, item) => sum + item.count, 0);
  return unreadEvents + pendingActions;
}

function purgeOldRecords(guildId, days) {
  const cutoff = `-${days} days`;
  const warnings = db.prepare(`
    DELETE FROM warnings WHERE guild_id = ? AND created_at < datetime('now', 'localtime', ?)
  `).run(guildId, cutoff).changes;
  const modCases = db.prepare(`
    DELETE FROM mod_cases WHERE guild_id = ? AND created_at < datetime('now', 'localtime', ?)
  `).run(guildId, cutoff).changes;
  const auditLog = db.prepare(`
    DELETE FROM server_audit_log WHERE guild_id = ? AND created_at < datetime('now', 'localtime', ?)
  `).run(guildId, cutoff).changes;
  return { warnings, modCases, auditLog };
}

function getGuildsWithRetentionEnabled() {
  return db.prepare(`
    SELECT guild_id, value FROM config_overrides WHERE key = 'DATA_RETENTION_DAYS'
  `).all().map(r => ({ guildId: r.guild_id, days: JSON.parse(r.value) })).filter(g => g.days > 0);
}

function createDataDeletionRequest(guildId, userId) {
  const existing = db.prepare(`
    SELECT id FROM data_deletion_requests WHERE guild_id = ? AND user_id = ? AND status = 'pending'
  `).get(guildId, userId);
  if (existing) return existing.id;

  return db.prepare(`
    INSERT INTO data_deletion_requests (guild_id, user_id) VALUES (?, ?)
  `).run(guildId, userId).lastInsertRowid;
}

function getPendingDeletionRequests(guildId) {
  return db.prepare(`
    SELECT * FROM data_deletion_requests WHERE guild_id = ? AND status = 'pending' ORDER BY id ASC
  `).all(guildId);
}

function executeDataDeletion(requestId, resolvedBy, guildId) {
  const req = guildId
    ? db.prepare('SELECT * FROM data_deletion_requests WHERE id = ? AND guild_id = ? AND status = ?').get(requestId, guildId, 'pending')
    : db.prepare('SELECT * FROM data_deletion_requests WHERE id = ? AND status = ?').get(requestId, 'pending');
  if (!req) return false;

  const { guild_id: reqGuildId, user_id: userId } = req;
  guildId = reqGuildId;
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM users WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
    db.prepare('DELETE FROM point_history WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
    db.prepare('DELETE FROM tickets WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
    db.prepare('DELETE FROM suggestions WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
    db.prepare(`UPDATE warnings SET user_id = 'deleted-user' WHERE guild_id = ? AND user_id = ?`).run(guildId, userId);
    db.prepare(`UPDATE mod_cases SET user_id = 'deleted-user' WHERE guild_id = ? AND user_id = ?`).run(guildId, userId);
    db.prepare(`
      UPDATE data_deletion_requests SET status = 'completed', resolved_by = ?, resolved_at = datetime('now','localtime')
      WHERE id = ?
    `).run(resolvedBy, requestId);
  });
  tx();
  return true;
}

function getTicketStats(guildId) {
  const open = db.prepare(`SELECT COUNT(*) AS c FROM tickets WHERE guild_id = ? AND status != 'closed'`).get(guildId).c;
  const closed = db.prepare(`SELECT COUNT(*) AS c FROM tickets WHERE guild_id = ? AND status = 'closed'`).get(guildId).c;
  return { open, closed, total: open + closed };
}

function getTicketVolumeByDepartment(guildId) {
  return db.prepare(`
    SELECT COALESCE(d.name, 'بلا قسم') AS label, COUNT(*) AS value
    FROM tickets t
    LEFT JOIN ticket_departments d ON d.id = t.department_id
    WHERE t.guild_id = ?
    GROUP BY label
    ORDER BY value DESC
  `).all(guildId);
}

function getRecentTickets(guildId, limit = 30, { priority = null } = {}) {
  if (priority && TICKET_PRIORITIES.includes(priority)) {
    return db.prepare('SELECT * FROM tickets WHERE guild_id = ? AND priority = ? ORDER BY id DESC LIMIT ?').all(guildId, priority, limit);
  }
  return db.prepare('SELECT * FROM tickets WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

const TICKET_EXPORT_MAX_ROWS = 5000;
function getTicketsForExport(guildId, { priority = null, limit = TICKET_EXPORT_MAX_ROWS } = {}) {
  const safeLimit = Math.min(TICKET_EXPORT_MAX_ROWS, Math.max(1, Math.floor(Number(limit)) || TICKET_EXPORT_MAX_ROWS));
  const cols = 'id, user_id, subject, status, priority, claimed_by, closed_by, created_at, closed_at, first_response_at, reopen_count';
  if (priority && TICKET_PRIORITIES.includes(priority)) {
    return db.prepare(`SELECT ${cols} FROM tickets WHERE guild_id = ? AND priority = ? ORDER BY id DESC LIMIT ?`).all(guildId, priority, safeLimit);
  }
  return db.prepare(`SELECT ${cols} FROM tickets WHERE guild_id = ? ORDER BY id DESC LIMIT ?`).all(guildId, safeLimit);
}

(function migrateShopProbotSupport() {
  const addColumn = (table, col, type) => {
    const existing = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
    if (!existing.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  };
  addColumn('shop_products', 'probot_enabled', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('shop_orders', 'probot_required_snapshot', 'INTEGER');
  db.exec(`
    CREATE TABLE IF NOT EXISTS shop_probot_payments (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id       TEXT NOT NULL,
      order_id       INTEGER NOT NULL,
      message_id     TEXT NOT NULL UNIQUE,
      payer_user_id  TEXT NOT NULL,
      gross_amount   INTEGER NOT NULL,
      net_amount     INTEGER NOT NULL,
      created_at     TEXT DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_shop_probot_payments_order ON shop_probot_payments(order_id, guild_id);
  `);
})();

(function migrateNotificationDigest() {
  const cols = db.prepare('PRAGMA table_info(notification_prefs)').all().map(c => c.name);
  if (!cols.includes('dm_digest')) db.exec("ALTER TABLE notification_prefs ADD COLUMN dm_digest TEXT NOT NULL DEFAULT 'off'");
  if (!cols.includes('last_digest_ms')) db.exec('ALTER TABLE notification_prefs ADD COLUMN last_digest_ms INTEGER');
})();

(function migrateGiveawayRequirements() {
  const cols = db.prepare('PRAGMA table_info(giveaways)').all().map(c => c.name);
  if (!cols.includes('req_role_id')) db.exec('ALTER TABLE giveaways ADD COLUMN req_role_id TEXT');
  if (!cols.includes('min_points')) db.exec('ALTER TABLE giveaways ADD COLUMN min_points INTEGER');
  db.exec(`
    CREATE TABLE IF NOT EXISTS giveaway_draws (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      giveaway_id INTEGER NOT NULL,
      guild_id    TEXT NOT NULL,
      round       INTEGER NOT NULL,           -- 0 = السحب الأصلي، 1.. = إعادة سحب
      drawn_by    TEXT,                       -- معرّف من أعاد السحب (NULL = تلقائي عند الانتهاء)
      winners     TEXT NOT NULL,              -- JSON array
      created_at  TEXT DEFAULT (datetime('now','localtime')),
      UNIQUE (giveaway_id, round)
    );
    CREATE INDEX IF NOT EXISTS idx_giveaway_draws_gw ON giveaway_draws (guild_id, giveaway_id);
  `);
})();

(function migrateDailyStreaks() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS daily_streaks (
      guild_id     TEXT NOT NULL,
      user_id      TEXT NOT NULL,
      streak       INTEGER NOT NULL DEFAULT 0,
      best_streak  INTEGER NOT NULL DEFAULT 0,
      total_claims INTEGER NOT NULL DEFAULT 0,
      last_day     TEXT NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    )
  `);
})();

(function migrateQuests() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS quests (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id      TEXT NOT NULL,
      title         TEXT NOT NULL,
      metric        TEXT NOT NULL DEFAULT 'messages',
      target        INTEGER NOT NULL,
      reward_points INTEGER NOT NULL DEFAULT 0,
      active        INTEGER NOT NULL DEFAULT 1,
      created_by    TEXT,
      created_at    TEXT DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_quests_guild ON quests (guild_id, active);
    CREATE TABLE IF NOT EXISTS quest_progress (
      guild_id     TEXT NOT NULL,
      user_id      TEXT NOT NULL,
      quest_id     INTEGER NOT NULL,
      day          TEXT NOT NULL,
      progress     INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      PRIMARY KEY (guild_id, user_id, quest_id, day)
    );
  `);
})();

(function migrateAutomationBudget() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS automation_budget (
      guild_id TEXT NOT NULL,
      rule_id  INTEGER NOT NULL,
      bucket   INTEGER NOT NULL,
      count    INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (guild_id, rule_id, bucket)
    )
  `);
})();

(function migrateUserAppearance() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_appearance (
      user_id    TEXT PRIMARY KEY,
      prefs      TEXT NOT NULL,
      theme      TEXT NOT NULL DEFAULT 'system',
      updated_at INTEGER NOT NULL
    )
  `);
})();

(function migrateApplyTypePolicy() {
  const cols = db.prepare('PRAGMA table_info(apply_types)').all().map(c => c.name);
  if (!cols.includes('cooldown_days')) db.exec('ALTER TABLE apply_types ADD COLUMN cooldown_days INTEGER');
  if (!cols.includes('approver_role_ids')) db.exec("ALTER TABLE apply_types ADD COLUMN approver_role_ids TEXT NOT NULL DEFAULT '[]'");
})();

(function migrateShopCouponsRefunds() {
  const addColumn = (table, col, type) => {
    const existing = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
    if (!existing.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  };
  db.exec(`
    CREATE TABLE IF NOT EXISTS shop_coupons (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id     TEXT NOT NULL,
      code         TEXT NOT NULL,
      percent_off  INTEGER NOT NULL,
      max_uses     INTEGER,
      uses         INTEGER NOT NULL DEFAULT 0,
      expires_at   TEXT,
      product_id   INTEGER,
      active       INTEGER NOT NULL DEFAULT 1,
      created_by   TEXT,
      created_at   TEXT DEFAULT (datetime('now','localtime')),
      UNIQUE (guild_id, code)
    );
  `);
  addColumn('shop_orders', 'coupon_id', 'INTEGER');
  addColumn('shop_orders', 'coupon_code_snapshot', 'TEXT');
  addColumn('shop_orders', 'discount_percent_snapshot', 'INTEGER');
  addColumn('shop_orders', 'refunded_by', 'TEXT');
  addColumn('shop_orders', 'refunded_at', 'TEXT');
  addColumn('shop_orders', 'refund_reason', 'TEXT');
})();

(function migrateStatChannels() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS stat_channels (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id       TEXT NOT NULL,
      channel_id     TEXT NOT NULL,
      stat_type      TEXT NOT NULL, -- 'member_count' | 'boost_count'
      name_template  TEXT NOT NULL,
      last_value     INTEGER,
      created_by     TEXT,
      created_at     TEXT DEFAULT (datetime('now','localtime')),
      UNIQUE(guild_id, channel_id)
    );
    CREATE INDEX IF NOT EXISTS idx_stat_channels_guild ON stat_channels(guild_id);
  `);
})();

const STAT_CHANNEL_TYPES = ['member_count', 'boost_count'];

function createStatChannel(guildId, channelId, statType, nameTemplate, createdBy) {
  const result = db.prepare(`
    INSERT INTO stat_channels (guild_id, channel_id, stat_type, name_template, created_by)
    VALUES (?, ?, ?, ?, ?)
  `).run(guildId, channelId, statType, nameTemplate, createdBy);
  return result.lastInsertRowid;
}

function getStatChannels(guildId) {
  return db.prepare('SELECT * FROM stat_channels WHERE guild_id = ? ORDER BY id DESC').all(guildId);
}

function getAllStatChannels() {
  return db.prepare('SELECT * FROM stat_channels').all();
}

function deleteStatChannel(id, guildId) {
  const result = db.prepare('DELETE FROM stat_channels WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function updateStatChannelLastValue(id, value) {
  db.prepare('UPDATE stat_channels SET last_value = ? WHERE id = ?').run(value, id);
}

function getStatChannelCount(guildId) {
  return db.prepare('SELECT COUNT(*) AS c FROM stat_channels WHERE guild_id = ?').get(guildId).c;
}

function getShopProducts(guildId, { onlyEnabled = false } = {}) {
  const query = onlyEnabled
    ? 'SELECT * FROM shop_products WHERE guild_id = ? AND enabled = 1 ORDER BY position, id'
    : 'SELECT * FROM shop_products WHERE guild_id = ? ORDER BY position, id';
  return db.prepare(query).all(guildId);
}

function getShopProduct(id, guildId) {
  return db.prepare('SELECT * FROM shop_products WHERE id = ? AND guild_id = ?').get(id, guildId);
}

function createShopProduct(guildId, data) {
  const maxPos = db.prepare('SELECT MAX(position) AS p FROM shop_products WHERE guild_id = ?').get(guildId).p;
  const result = db.prepare(`
    INSERT INTO shop_products (guild_id, name, description, price, currency_label, payment_instructions, reward_type, reward_role_id, stock, enabled, position, probot_enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    guildId, data.name, data.description || null, data.price, data.currency_label || 'USD',
    data.payment_instructions || null, data.reward_type || 'manual', data.reward_role_id || null,
    data.stock === '' || data.stock == null ? null : Number(data.stock),
    data.enabled ? 1 : 0, (maxPos ?? -1) + 1, data.probot_enabled ? 1 : 0,
  );
  return result.lastInsertRowid;
}

function updateShopProduct(id, guildId, data) {
  const existing = getShopProduct(id, guildId);
  if (!existing) return false;
  db.prepare(`
    UPDATE shop_products SET
      name = ?, description = ?, price = ?, currency_label = ?, payment_instructions = ?,
      reward_type = ?, reward_role_id = ?, stock = ?, enabled = ?, probot_enabled = ?
    WHERE id = ? AND guild_id = ?
  `).run(
    data.name, data.description || null, data.price, data.currency_label || 'USD',
    data.payment_instructions || null, data.reward_type || 'manual', data.reward_role_id || null,
    data.stock === '' || data.stock == null ? null : Number(data.stock),
    data.enabled ? 1 : 0,
    data.probot_enabled === undefined ? existing.probot_enabled : (data.probot_enabled ? 1 : 0),
    id, guildId,
  );
  return true;
}

function deleteShopProduct(id, guildId) {
  const result = db.prepare('DELETE FROM shop_products WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function decrementShopProductStock(id, guildId) {
  return db.prepare(`
    UPDATE shop_products SET stock = stock - 1 WHERE id = ? AND guild_id = ? AND stock IS NOT NULL AND stock > 0
  `).run(id, guildId).changes > 0;
}

const SHOP_HOLD_HOURS = 48;
const SHOP_HOLD_SQL = `(SELECT COUNT(*) FROM shop_orders o WHERE o.product_id = p.id AND o.guild_id = p.guild_id AND o.status = 'pending' AND o.created_at >= datetime('now','localtime','-${SHOP_HOLD_HOURS} hours'))`;

function getShopProductAvailability(id, guildId) {
  const r = db.prepare(`SELECT p.stock, ${SHOP_HOLD_SQL} AS held FROM shop_products p WHERE p.id = ? AND p.guild_id = ?`).get(id, guildId);
  if (!r || r.stock == null) return null;
  return Math.max(0, r.stock - r.held);
}

const SHOP_COUPON_CODE_RE = /^[A-Z0-9]{3,20}$/;
const SHOP_COUPON_MAX_PERCENT = 90;

function discountedShopPrice(price, percentOff) {
  return Math.round(Number(price) * (100 - percentOff)) / 100;
}

function checkShopCoupon(guildId, code, productId, buyerUserId) {
  const norm = String(code || '').trim().toUpperCase();
  if (!SHOP_COUPON_CODE_RE.test(norm)) return { error: 'invalid' };
  const c = db.prepare('SELECT * FROM shop_coupons WHERE guild_id = ? AND code = ?').get(guildId, norm);
  if (!c || !c.active) return { error: 'invalid' };
  if (c.product_id != null && c.product_id !== productId) return { error: 'wrong_product' };
  if (c.expires_at && c.expires_at <= new Date().toISOString()) return { error: 'expired' };
  if (c.max_uses != null && c.uses >= c.max_uses) return { error: 'exhausted' };
  if (buyerUserId) {
    const used = db.prepare("SELECT 1 FROM shop_orders WHERE guild_id = ? AND coupon_id = ? AND buyer_user_id = ? AND status IN ('pending','confirmed') LIMIT 1").get(guildId, c.id, buyerUserId);
    if (used) return { error: 'already_used' };
  }
  return { coupon: c };
}

function createShopOrderIfAvailable(guildId, args) {
  const run = db.transaction(() => {
    const avail = getShopProductAvailability(args.product.id, guildId);
    if (avail !== null && avail <= 0) return null;
    if (!args.couponCode) return createShopOrder(guildId, args);

    const chk = checkShopCoupon(guildId, args.couponCode, args.product.id, args.buyerUserId);
    if (chk.error) return { error: chk.error };
    const claimed = db.prepare(`
      UPDATE shop_coupons SET uses = uses + 1
      WHERE id = ? AND guild_id = ? AND active = 1 AND (max_uses IS NULL OR uses < max_uses)
    `).run(chk.coupon.id, guildId).changes > 0;
    if (!claimed) return { error: 'exhausted' };
    const price = discountedShopPrice(args.product.price, chk.coupon.percent_off);
    const probotRequired = args.probotFromPrice ? args.probotFromPrice(price) : args.probotRequired;
    return createShopOrder(guildId, { ...args, probotRequired, price, coupon: chk.coupon });
  });
  return run.immediate();
}

function createShopOrder(guildId, { product, buyerUserId, ticketId, channelId, probotRequired = null, price = null, coupon = null }) {
  const result = db.prepare(`
    INSERT INTO shop_orders (guild_id, product_id, product_name_snapshot, price_snapshot, currency_label_snapshot, buyer_user_id, ticket_id, channel_id, status, probot_required_snapshot,
      coupon_id, coupon_code_snapshot, discount_percent_snapshot)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)
  `).run(guildId, product.id, product.name, price ?? product.price, product.currency_label, buyerUserId, ticketId || null, channelId || null,
    Number.isInteger(probotRequired) && probotRequired > 0 ? probotRequired : null,
    coupon ? coupon.id : null, coupon ? coupon.code : null, coupon ? coupon.percent_off : null);
  return result.lastInsertRowid;
}

function getShopCoupons(guildId) {
  return db.prepare('SELECT * FROM shop_coupons WHERE guild_id = ? ORDER BY id DESC').all(guildId);
}
function createShopCoupon(guildId, { code, percentOff, maxUses = null, expiresAt = null, productId = null }, createdBy = null) {
  const r = db.prepare(`
    INSERT OR IGNORE INTO shop_coupons (guild_id, code, percent_off, max_uses, expires_at, product_id, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(guildId, String(code).toUpperCase(), percentOff, maxUses, expiresAt, productId, createdBy);
  return r.changes > 0 ? r.lastInsertRowid : false;
}
function setShopCouponActive(id, guildId, active) {
  return db.prepare('UPDATE shop_coupons SET active = ? WHERE id = ? AND guild_id = ?').run(active ? 1 : 0, id, guildId).changes > 0;
}

function releaseShopCouponForOrder(orderId, guildId) {
  const tx = db.transaction(() => {
    const o = db.prepare('SELECT coupon_id FROM shop_orders WHERE id = ? AND guild_id = ?').get(orderId, guildId);
    if (!o || o.coupon_id == null) return false;
    db.prepare('UPDATE shop_coupons SET uses = MAX(0, uses - 1) WHERE id = ? AND guild_id = ?').run(o.coupon_id, guildId);
    db.prepare('UPDATE shop_orders SET coupon_id = NULL WHERE id = ? AND guild_id = ?').run(orderId, guildId); // اللقطة النصية تبقى للسجل
    return true;
  });
  return tx();
}

function refundShopOrder(id, guildId, refundedBy, reason) {
  const tx = db.transaction(() => {
    const r = db.prepare(`
      UPDATE shop_orders SET status = 'refunded', refunded_by = ?, refunded_at = datetime('now','localtime'), refund_reason = ?
      WHERE id = ? AND guild_id = ? AND status = 'confirmed'
    `).run(refundedBy, reason, id, guildId);
    if (r.changes === 0) return false;
    releaseShopCouponForOrder(id, guildId);
    return true;
  });
  return tx();
}

/** يعيد وحدة مخزون (بعد استرداد). لا أثر لمخزون غير محدود. */
function restoreShopProductStock(id, guildId) {
  return db.prepare('UPDATE shop_products SET stock = stock + 1 WHERE id = ? AND guild_id = ? AND stock IS NOT NULL').run(id, guildId).changes > 0;
}

function getShopOrderForProbotByChannel(channelId, guildId) {
  return db.prepare(`
    SELECT * FROM shop_orders
    WHERE channel_id = ? AND guild_id = ? AND probot_required_snapshot IS NOT NULL
    ORDER BY id DESC LIMIT 1
  `).get(channelId, guildId);
}

function recordShopProbotPayment(guildId, orderId, { messageId, payerUserId, gross, net }) {
  const result = db.prepare(`
    INSERT OR IGNORE INTO shop_probot_payments (guild_id, order_id, message_id, payer_user_id, gross_amount, net_amount)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(guildId, orderId, String(messageId), String(payerUserId), gross, net);
  return result.changes > 0;
}

function getShopProbotPaidNet(orderId, guildId) {
  return db.prepare(`
    SELECT COALESCE(SUM(net_amount), 0) AS total FROM shop_probot_payments WHERE order_id = ? AND guild_id = ?
  `).get(orderId, guildId).total;
}

function getShopProbotPayments(orderId, guildId) {
  return db.prepare('SELECT * FROM shop_probot_payments WHERE order_id = ? AND guild_id = ? ORDER BY id').all(orderId, guildId);
}

function getShopOrder(id, guildId) {
  return db.prepare('SELECT * FROM shop_orders WHERE id = ? AND guild_id = ?').get(id, guildId);
}

function getShopOrderByTicket(ticketId) {
  return db.prepare('SELECT * FROM shop_orders WHERE ticket_id = ?').get(ticketId);
}

function getShopOrderByPaypalOrderId(paypalOrderId) {
  return db.prepare('SELECT * FROM shop_orders WHERE paypal_order_id = ?').get(paypalOrderId);
}

function setShopOrderPaypalId(id, guildId, paypalOrderId) {
  db.prepare('UPDATE shop_orders SET paypal_order_id = ? WHERE id = ? AND guild_id = ?').run(paypalOrderId, id, guildId);
}

function confirmShopOrder(id, guildId, confirmedByUserId) {
  const result = db.prepare(`
    UPDATE shop_orders SET status = 'confirmed', confirmed_by_user_id = ?, confirmed_at = datetime('now','localtime')
    WHERE id = ? AND guild_id = ? AND status = 'pending'
  `).run(confirmedByUserId, id, guildId);
  return result.changes > 0;
}

function cancelShopOrder(id, guildId) {
  const tx = db.transaction(() => {
    const result = db.prepare(`
      UPDATE shop_orders SET status = 'cancelled' WHERE id = ? AND guild_id = ? AND status = 'pending'
    `).run(id, guildId);
    if (result.changes === 0) return false;
    releaseShopCouponForOrder(id, guildId); // الطلب الملغى يحرّر استخدام الكوبون
    return true;
  });
  return tx();
}

function getShopOrders(guildId, { status = null, limit = 50 } = {}) {
  if (status) {
    return db.prepare('SELECT * FROM shop_orders WHERE guild_id = ? AND status = ? ORDER BY id DESC LIMIT ?').all(guildId, status, limit);
  }
  return db.prepare('SELECT * FROM shop_orders WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

function getShopStats(guildId) {
  const confirmed = db.prepare(`SELECT COUNT(*) c, COALESCE(SUM(price_snapshot), 0) revenue FROM shop_orders WHERE guild_id = ? AND status = 'confirmed'`).get(guildId);
  const pending = db.prepare(`SELECT COUNT(*) c FROM shop_orders WHERE guild_id = ? AND status = 'pending'`).get(guildId).c;
  const refundedCount = db.prepare(`SELECT COUNT(*) c FROM shop_orders WHERE guild_id = ? AND status = 'refunded'`).get(guildId).c;
  return { confirmedCount: confirmed.c, pendingCount: pending, refundedCount, revenueByCurrency: getShopRevenueByCurrency(guildId) };
}

function getShopRevenueByCurrency(guildId) {
  return db.prepare(`
    SELECT currency_label_snapshot AS currency, COALESCE(SUM(price_snapshot), 0) AS total, COUNT(*) AS count
    FROM shop_orders WHERE guild_id = ? AND status = 'confirmed'
    GROUP BY currency_label_snapshot
  `).all(guildId);
}

function getPaymentGateway(guildId, provider = 'paypal') {
  return db.prepare('SELECT * FROM payment_gateways WHERE guild_id = ? AND provider = ?').get(guildId, provider);
}

function setPaymentGateway(guildId, provider, data) {
  const existing = getPaymentGateway(guildId, provider);
  db.prepare(`
    INSERT INTO payment_gateways (guild_id, provider, client_id, client_secret, webhook_id, mode, enabled, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET
      client_id = excluded.client_id, client_secret = excluded.client_secret, webhook_id = excluded.webhook_id,
      mode = excluded.mode, enabled = excluded.enabled, updated_at = excluded.updated_at
  `).run(
    guildId, provider,
    data.client_id !== undefined ? data.client_id : existing?.client_id ?? null,
    data.client_secret !== undefined ? data.client_secret : existing?.client_secret ?? null,
    data.webhook_id !== undefined ? data.webhook_id : existing?.webhook_id ?? null,
    data.mode || existing?.mode || 'live',
    data.enabled ? 1 : 0,
  );
}

function getStarboardPost(originalMessageId) {
  return db.prepare('SELECT * FROM starboard_posts WHERE original_message_id = ?').get(originalMessageId);
}

function upsertStarboardPost(guildId, originalMessageId, originalChannelId, starboardMessageId, starCount) {
  db.prepare(`
    INSERT INTO starboard_posts (guild_id, original_message_id, original_channel_id, starboard_message_id, star_count)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(original_message_id) DO UPDATE SET star_count = excluded.star_count,
      starboard_message_id = COALESCE(excluded.starboard_message_id, starboard_posts.starboard_message_id)
  `).run(guildId, originalMessageId, originalChannelId, starboardMessageId, starCount);
}

function createGiveaway(guildId, channelId, prize, winnerCount, hostId, endsAt, { reqRoleId = null, minPoints = null } = {}) {
  const result = db.prepare(`
    INSERT INTO giveaways (guild_id, channel_id, prize, winner_count, host_id, ends_at, req_role_id, min_points) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(guildId, channelId, prize, winnerCount, hostId, endsAt, reqRoleId, minPoints);
  return result.lastInsertRowid;
}

function drawGiveaway(giveawayId, guildId, winnerCount, drawnBy, pickFn, isReroll = false) {
  const tx = db.transaction(() => {
    const prev = db.prepare('SELECT round, winners FROM giveaway_draws WHERE giveaway_id = ? AND guild_id = ? ORDER BY round DESC').all(giveawayId, guildId);
    const previousWinners = new Set(prev.flatMap(r => { try { return JSON.parse(r.winners); } catch { return []; } }));
    const entrants = db.prepare('SELECT user_id FROM giveaway_entries WHERE giveaway_id = ?').all(giveawayId).map(r => r.user_id);
    const fresh = entrants.filter(u => !previousWinners.has(u));
    const pool = fresh.length > 0 ? fresh : [];
    const winners = pickFn(pool, winnerCount);
    const round = prev.length > 0 ? prev[0].round + 1 : (isReroll ? 1 : 0);
    db.prepare('INSERT INTO giveaway_draws (giveaway_id, guild_id, round, drawn_by, winners) VALUES (?, ?, ?, ?, ?)').run(giveawayId, guildId, round, drawnBy || null, JSON.stringify(winners));
    return { round, winners, entrantCount: entrants.length };
  });
  try { return tx(); } catch (e) { if (/UNIQUE/.test(String(e.message))) return null; throw e; }
}

function claimDaily(guildId, userId, rewardFn) {
  const tx = db.transaction(() => {
    const { today, yesterday } = db.prepare("SELECT date('now','localtime') AS today, date('now','localtime','-1 day') AS yesterday").get();
    const row = db.prepare('SELECT streak, best_streak, last_day FROM daily_streaks WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
    if (row && row.last_day === today) return { claimed: false, streak: row.streak };
    const streak = row && row.last_day === yesterday ? row.streak + 1 : 1;
    const best = Math.max(streak, row?.best_streak || 0);
    const points = Math.max(0, Math.floor(Number(rewardFn(streak)) || 0));
    db.prepare(`
      INSERT INTO daily_streaks (guild_id, user_id, streak, best_streak, total_claims, last_day) VALUES (?, ?, ?, ?, 1, ?)
      ON CONFLICT(guild_id, user_id) DO UPDATE SET streak = excluded.streak, best_streak = excluded.best_streak, total_claims = total_claims + 1, last_day = excluded.last_day
      WHERE last_day != excluded.last_day
    `).run(guildId, userId, streak, best, today);
    if (points > 0) addPoints(userId, guildId, points, `مكافأة يومية (تتابع ${streak})`);
    return { claimed: true, streak, best, points };
  });
  return tx();
}

function getDailyStreak(guildId, userId) {
  return db.prepare('SELECT streak, best_streak, total_claims, last_day FROM daily_streaks WHERE guild_id = ? AND user_id = ?').get(guildId, userId) || null;
}

function createQuest(guildId, { title, metric = 'messages', target, rewardPoints }, createdBy) {
  return db.prepare('INSERT INTO quests (guild_id, title, metric, target, reward_points, created_by) VALUES (?, ?, ?, ?, ?, ?)')
    .run(guildId, title, metric, target, rewardPoints, createdBy || null).lastInsertRowid;
}
function getQuests(guildId, { activeOnly = false } = {}) {
  return db.prepare(`SELECT * FROM quests WHERE guild_id = ? ${activeOnly ? 'AND active = 1' : ''} ORDER BY id ASC`).all(guildId);
}
function countQuests(guildId) { return db.prepare('SELECT COUNT(*) AS n FROM quests WHERE guild_id = ?').get(guildId).n; }
function setQuestActive(id, guildId, active) { return db.prepare('UPDATE quests SET active = ? WHERE id = ? AND guild_id = ?').run(active ? 1 : 0, id, guildId).changes > 0; }
function removeQuest(id, guildId) {
  return db.transaction(() => {
    const r = db.prepare('DELETE FROM quests WHERE id = ? AND guild_id = ?').run(id, guildId);
    if (r.changes) db.prepare('DELETE FROM quest_progress WHERE quest_id = ? AND guild_id = ?').run(id, guildId); // تقدّم هذه المهمة فقط
    return r.changes > 0;
  })();
}

function recordQuestProgress(guildId, userId, metric, delta = 1) {
  return db.transaction(() => {
    const quests = db.prepare('SELECT id, title, target, reward_points FROM quests WHERE guild_id = ? AND active = 1 AND metric = ?').all(guildId, metric);
    const done = [];
    const day = db.prepare("SELECT date('now','localtime') AS d").get().d;
    for (const q of quests) {
      db.prepare(`INSERT INTO quest_progress (guild_id, user_id, quest_id, day, progress) VALUES (?, ?, ?, ?, ?)
                  ON CONFLICT(guild_id, user_id, quest_id, day) DO UPDATE SET progress = progress + excluded.progress
                  WHERE completed_at IS NULL`).run(guildId, userId, q.id, day, delta);
      const claimed = db.prepare(`UPDATE quest_progress SET completed_at = datetime('now','localtime')
                                  WHERE guild_id = ? AND user_id = ? AND quest_id = ? AND day = ? AND completed_at IS NULL AND progress >= ?`).run(guildId, userId, q.id, day, q.target);
      if (claimed.changes > 0) {
        if (q.reward_points > 0) addPoints(userId, guildId, q.reward_points, `مهمة يومية: ${q.title}`.slice(0, 120));
        done.push({ id: q.id, title: q.title, reward_points: q.reward_points });
      }
    }
    return done;
  })();
}

/** تقدّم العضو اليوم بكل مهام السيرفر الفعّالة */
function getQuestProgressToday(guildId, userId) {
  return db.prepare(`
    SELECT q.id, q.title, q.metric, q.target, q.reward_points, COALESCE(p.progress, 0) AS progress, p.completed_at
    FROM quests q
    LEFT JOIN quest_progress p ON p.quest_id = q.id AND p.guild_id = q.guild_id AND p.user_id = ? AND p.day = date('now','localtime')
    WHERE q.guild_id = ? AND q.active = 1 ORDER BY q.id`).all(userId, guildId);
}

function getGiveawayDraws(giveawayId, guildId) {
  return db.prepare('SELECT round, drawn_by, winners, created_at FROM giveaway_draws WHERE giveaway_id = ? AND guild_id = ? ORDER BY round ASC').all(giveawayId, guildId)
    .map(r => ({ ...r, winners: (() => { try { return JSON.parse(r.winners); } catch { return []; } })() }));
}

function setGiveawayMessage(id, messageId) {
  db.prepare('UPDATE giveaways SET message_id = ? WHERE id = ?').run(messageId, id);
}

function getGiveaway(id) {
  return db.prepare('SELECT * FROM giveaways WHERE id = ?').get(id);
}

function getDueGiveaways() {
  return db.prepare(`SELECT * FROM giveaways WHERE status = 'active' AND ends_at <= ?`).all(Date.now());
}

function markGiveawayEnded(id) {
  const result = db.prepare(`UPDATE giveaways SET status = 'ended' WHERE id = ? AND status = 'active'`).run(id);
  return result.changes === 1;
}

function enterGiveaway(giveawayId, userId) {
  try {
    const result = db.prepare('INSERT OR IGNORE INTO giveaway_entries (giveaway_id, user_id) VALUES (?, ?)').run(giveawayId, userId);
    return result.changes === 1; // true = دخل لأول مرة، false = كان داخل مسبقاً
  } catch {
    return false;
  }
}

function getGiveawayEntryCount(giveawayId) {
  return db.prepare('SELECT COUNT(*) AS c FROM giveaway_entries WHERE giveaway_id = ?').get(giveawayId).c;
}

function getGiveawayEntrants(giveawayId) {
  return db.prepare('SELECT user_id FROM giveaway_entries WHERE giveaway_id = ?').all(giveawayId).map(r => r.user_id);
}

function getActiveGiveaways(guildId) {
  return db.prepare(`SELECT * FROM giveaways WHERE guild_id = ? AND status = 'active' ORDER BY ends_at ASC`).all(guildId);
}

function getRecentGiveaways(guildId, limit = 30) {
  return db.prepare('SELECT * FROM giveaways WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

function getTopStarboardPosts(guildId, limit = 20) {
  return db.prepare('SELECT * FROM starboard_posts WHERE guild_id = ? ORDER BY star_count DESC LIMIT ?').all(guildId, limit);
}

function addAutoResponse(guildId, trigger, response, matchType, createdBy) {
  const result = db.prepare(`
    INSERT INTO auto_responses (guild_id, trigger, response, match_type, created_by) VALUES (?, ?, ?, ?, ?)
  `).run(guildId, trigger.toLowerCase(), response, matchType, createdBy);
  return result.lastInsertRowid;
}

function removeAutoResponse(id, guildId) {
  const result = db.prepare('DELETE FROM auto_responses WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function getAutoResponses(guildId) {
  return db.prepare('SELECT * FROM auto_responses WHERE guild_id = ? ORDER BY id DESC').all(guildId);
}

function createPoll(guildId, channelId, question, options, hostId, endsAt) {
  const result = db.prepare(`
    INSERT INTO polls (guild_id, channel_id, question, options, host_id, ends_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(guildId, channelId, question, JSON.stringify(options), hostId, endsAt);
  return result.lastInsertRowid;
}

function setPollMessage(id, messageId) {
  db.prepare('UPDATE polls SET message_id = ? WHERE id = ?').run(messageId, id);
}

function getPoll(id) {
  const row = db.prepare('SELECT * FROM polls WHERE id = ?').get(id);
  if (!row) return null;
  return { ...row, options: JSON.parse(row.options) };
}

function votePoll(pollId, userId, optionIndex) {
  const existing = db.prepare('SELECT option_index FROM poll_votes WHERE poll_id = ? AND user_id = ?').get(pollId, userId);
  if (existing && existing.option_index === optionIndex) return false; // نفس الصوت، لا تغيير
  db.prepare(`
    INSERT INTO poll_votes (poll_id, user_id, option_index) VALUES (?, ?, ?)
    ON CONFLICT(poll_id, user_id) DO UPDATE SET option_index = excluded.option_index
  `).run(pollId, userId, optionIndex);
  return true;
}

function getPollResults(pollId, optionCount) {
  const counts = new Array(optionCount).fill(0);
  const rows = db.prepare('SELECT option_index, COUNT(*) AS c FROM poll_votes WHERE poll_id = ? GROUP BY option_index').all(pollId);
  for (const row of rows) {
    if (row.option_index >= 0 && row.option_index < optionCount) counts[row.option_index] = row.c;
  }
  return counts;
}

function getDuePolls() {
  return db.prepare(`SELECT * FROM polls WHERE status = 'active' AND ends_at IS NOT NULL AND ends_at <= ?`).all(Date.now())
    .map(row => ({ ...row, options: JSON.parse(row.options) }));
}

function closePoll(id) {
  const result = db.prepare(`UPDATE polls SET status = 'closed' WHERE id = ? AND status = 'active'`).run(id);
  return result.changes === 1;
}

function getRecentPolls(guildId, limit = 30) {
  return db.prepare('SELECT * FROM polls WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit)
    .map(row => ({ ...row, options: JSON.parse(row.options) }));
}

function setBirthday(userId, guildId, month, day, year = null) {
  db.prepare(`
    INSERT INTO birthdays (user_id, guild_id, month, day, year) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, guild_id) DO UPDATE SET month = excluded.month, day = excluded.day, year = excluded.year
  `).run(userId, guildId, month, day, year);
}

function removeBirthday(userId, guildId) {
  const result = db.prepare('DELETE FROM birthdays WHERE user_id = ? AND guild_id = ?').run(userId, guildId);
  return result.changes > 0;
}

function getBirthday(userId, guildId) {
  return db.prepare('SELECT * FROM birthdays WHERE user_id = ? AND guild_id = ?').get(userId, guildId);
}

function getTodaysUnannouncedBirthdays(guildId, month, day, currentYear) {
  return db.prepare(`
    SELECT * FROM birthdays
    WHERE guild_id = ? AND month = ? AND day = ?
      AND (last_announced_year IS NULL OR last_announced_year != ?)
  `).all(guildId, month, day, currentYear);
}

function markBirthdayAnnounced(userId, guildId, year) {
  db.prepare('UPDATE birthdays SET last_announced_year = ? WHERE user_id = ? AND guild_id = ?').run(year, userId, guildId);
}

function getUpcomingBirthdays(guildId, limit = 10) {
  return db.prepare('SELECT * FROM birthdays WHERE guild_id = ? ORDER BY month, day LIMIT ?').all(guildId, limit);
}

function addTempRole(guildId, userId, roleId, expiresAt, grantedBy) {
  const result = db.prepare(`
    INSERT INTO temp_roles (guild_id, user_id, role_id, expires_at, granted_by) VALUES (?, ?, ?, ?, ?)
  `).run(guildId, userId, roleId, expiresAt, grantedBy);
  return result.lastInsertRowid;
}

function getDueTempRoles() {
  return db.prepare(`SELECT * FROM temp_roles WHERE status = 'active' AND expires_at <= ?`).all(Date.now());
}

function createTempBan(guildId, userId, expiresAt, bannedBy, reason) {
  return Number(db.prepare(`
    INSERT INTO temp_bans (guild_id, user_id, expires_at, banned_by, reason) VALUES (?, ?, ?, ?, ?)
  `).run(guildId, userId, expiresAt, bannedBy, reason || null).lastInsertRowid);
}

function endActiveTempBans(guildId, userId, status) {
  return db.prepare(`
    UPDATE temp_bans SET status = ?, ended_at = datetime('now','localtime')
    WHERE guild_id = ? AND user_id = ? AND status = 'active'
  `).run(status, guildId, userId).changes;
}

function getDueTempBans(now = Date.now(), limit = 100) {
  return db.prepare(`SELECT * FROM temp_bans WHERE status = 'active' AND expires_at <= ? ORDER BY expires_at LIMIT ?`).all(now, limit);
}

function finishTempBan(id, status) {
  return db.prepare(`UPDATE temp_bans SET status = ?, ended_at = datetime('now','localtime') WHERE id = ?`).run(status, id).changes === 1;
}

function recordTempBanFailure(id, maxAttempts = 10) {
  db.prepare(`
    UPDATE temp_bans SET attempts = attempts + 1,
      status = CASE WHEN attempts + 1 >= ? THEN 'failed' ELSE status END,
      ended_at = CASE WHEN attempts + 1 >= ? THEN datetime('now','localtime') ELSE ended_at END
    WHERE id = ? AND status = 'active'
  `).run(maxAttempts, maxAttempts, id);
  return db.prepare('SELECT attempts, status FROM temp_bans WHERE id = ?').get(id);
}

function getTempBanById(id) {
  return db.prepare('SELECT * FROM temp_bans WHERE id = ?').get(id);
}

function getTempBansForGuild(guildId, limit = 50) {
  return db.prepare(`
    SELECT * FROM temp_bans WHERE guild_id = ?
    ORDER BY (status = 'active') DESC, CASE WHEN status = 'active' THEN expires_at END ASC, id DESC
    LIMIT ?
  `).all(guildId, limit);
}

const MOD_REQUEST_PENDING_CAP = 50;

function createModActionRequest({ guildId, actorId, action, targetUserId, reason = null, durationInput = null, deleteDays = 0 }) {
  const result = db.prepare(`
    INSERT INTO mod_action_requests (guild_id, actor_id, action, target_user_id, reason, duration_input, delete_days)
    SELECT ?, ?, ?, ?, ?, ?, ?
    WHERE NOT EXISTS (
      SELECT 1 FROM mod_action_requests
      WHERE guild_id = ? AND actor_id = ? AND action = ? AND target_user_id = ? AND status IN ('pending','processing')
    ) AND (
      SELECT COUNT(*) FROM mod_action_requests WHERE guild_id = ? AND status IN ('pending','processing')
    ) < ?
  `).run(guildId, actorId, action, targetUserId, reason, durationInput, deleteDays,
    guildId, actorId, action, targetUserId, guildId, MOD_REQUEST_PENDING_CAP);
  if (result.changes === 1) return { id: Number(result.lastInsertRowid), duplicate: false, full: false };
  const pending = db.prepare("SELECT COUNT(*) AS c FROM mod_action_requests WHERE guild_id = ? AND status IN ('pending','processing')").get(guildId).c;
  return { id: null, duplicate: pending < MOD_REQUEST_PENDING_CAP, full: pending >= MOD_REQUEST_PENDING_CAP };
}

function getPendingModActionRequests(limit = 10) {
  return db.prepare("SELECT * FROM mod_action_requests WHERE status = 'pending' ORDER BY id LIMIT ?").all(limit);
}

function claimModActionRequest(id) {
  return db.prepare("UPDATE mod_action_requests SET status = 'processing', claimed_at = datetime('now','localtime') WHERE id = ? AND status = 'pending'").run(id).changes === 1;
}

function finishModActionRequest(id, status, resultText, caseNumber = null) {
  return db.prepare(`
    UPDATE mod_action_requests SET status = ?, result_text = ?, case_number = ?, processed_at = datetime('now','localtime')
    WHERE id = ?
  `).run(status, resultText ? String(resultText).slice(0, 500) : null, caseNumber, id).changes === 1;
}

function failStaleModActionRequests(minutes = 2) {
  return db.prepare(`
    UPDATE mod_action_requests SET status = 'failed', result_text = 'interrupted', processed_at = datetime('now','localtime')
    WHERE status = 'processing' AND COALESCE(claimed_at, created_at) < datetime('now','localtime', ?)
  `).run(`-${Math.floor(minutes)} minutes`).changes;
}

function getModActionRequests(guildId, limit = 50) {
  return db.prepare('SELECT * FROM mod_action_requests WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

const TICKET_REQUEST_PENDING_CAP = 20;

function createTicketActionRequest({ guildId, actorId, ticketId, action }) {
  const result = db.prepare(`
    INSERT INTO ticket_action_requests (guild_id, actor_id, ticket_id, action)
    SELECT ?, ?, ?, ?
    WHERE NOT EXISTS (
      SELECT 1 FROM ticket_action_requests WHERE guild_id = ? AND ticket_id = ? AND action = ? AND status IN ('pending','processing')
    ) AND (
      SELECT COUNT(*) FROM ticket_action_requests WHERE guild_id = ? AND status IN ('pending','processing')
    ) < ?
  `).run(guildId, actorId, ticketId, action, guildId, ticketId, action, guildId, TICKET_REQUEST_PENDING_CAP);
  if (result.changes === 1) return { id: Number(result.lastInsertRowid), duplicate: false, full: false };
  const pending = db.prepare("SELECT COUNT(*) AS c FROM ticket_action_requests WHERE guild_id = ? AND status IN ('pending','processing')").get(guildId).c;
  return { id: null, duplicate: pending < TICKET_REQUEST_PENDING_CAP, full: pending >= TICKET_REQUEST_PENDING_CAP };
}

function getPendingTicketActionRequests(limit = 10) {
  return db.prepare("SELECT * FROM ticket_action_requests WHERE status = 'pending' ORDER BY id LIMIT ?").all(limit);
}

function claimTicketActionRequest(id) {
  return db.prepare("UPDATE ticket_action_requests SET status = 'processing', claimed_at = datetime('now','localtime') WHERE id = ? AND status = 'pending'").run(id).changes === 1;
}

function finishTicketActionRequest(id, status, resultText) {
  return db.prepare("UPDATE ticket_action_requests SET status = ?, result_text = ?, processed_at = datetime('now','localtime') WHERE id = ?")
    .run(status, resultText ? String(resultText).slice(0, 500) : null, id).changes === 1;
}

function failStaleTicketActionRequests(minutes = 2) {
  return db.prepare(`
    UPDATE ticket_action_requests SET status = 'failed', result_text = 'interrupted', processed_at = datetime('now','localtime')
    WHERE status = 'processing' AND COALESCE(claimed_at, created_at) < datetime('now','localtime', ?)
  `).run(`-${Math.floor(minutes)} minutes`).changes;
}

function getLatestTicketActionRequests(guildId, ticketIds) {
  const ids = (ticketIds || []).map(Number).filter(Number.isInteger);
  if (!ids.length) return new Map();
  const rows = db.prepare(`
    SELECT * FROM ticket_action_requests WHERE guild_id = ? AND ticket_id IN (${ids.map(() => '?').join(',')}) ORDER BY id
  `).all(guildId, ...ids);
  const map = new Map();
  for (const r of rows) map.set(r.ticket_id, r);
  return map;
}

function claimWeeklyDigest(guildId, weekKey) {
  return db.prepare('INSERT OR IGNORE INTO weekly_digest_log (guild_id, week_key) VALUES (?, ?)').run(guildId, weekKey).changes === 1;
}
/** تحرير الحجز عند فشل الإرسال فتُعاد المحاولة بالدورة التالية. */
function releaseWeeklyDigest(guildId, weekKey) {
  return db.prepare('DELETE FROM weekly_digest_log WHERE guild_id = ? AND week_key = ?').run(guildId, weekKey).changes === 1;
}

function getWeeklyDigestStats(guildId, from, to) {
  const count = (sql, ...p) => db.prepare(sql).get(...p).c;
  const dayFrom = from.slice(0, 10), dayTo = to.slice(0, 10);
  const act = db.prepare('SELECT COALESCE(SUM(message_count),0) AS m, COALESCE(SUM(voice_minutes),0) AS v FROM daily_activity WHERE guild_id = ? AND date >= ? AND date < ?').get(guildId, dayFrom, dayTo);
  return {
    joins: count("SELECT COUNT(*) AS c FROM server_audit_log WHERE guild_id = ? AND event_type = 'member_join' AND created_at >= ? AND created_at < ?", guildId, from, to),
    leaves: count("SELECT COUNT(*) AS c FROM server_audit_log WHERE guild_id = ? AND event_type = 'member_leave' AND created_at >= ? AND created_at < ?", guildId, from, to),
    earlyLeavers: count(`
      SELECT COUNT(DISTINCT j.target_id) AS c FROM server_audit_log j
      WHERE j.guild_id = ? AND j.event_type = 'member_join' AND j.created_at >= ? AND j.created_at < ? AND j.target_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM server_audit_log l WHERE l.guild_id = j.guild_id AND l.event_type = 'member_leave'
                    AND l.target_id = j.target_id AND l.created_at >= j.created_at AND l.created_at < ?)
    `, guildId, from, to, to),
    joinedMembers: count("SELECT COUNT(DISTINCT target_id) AS c FROM server_audit_log WHERE guild_id = ? AND event_type = 'member_join' AND created_at >= ? AND created_at < ? AND target_id IS NOT NULL", guildId, from, to),
    messages: act.m,
    voiceMinutes: act.v,
    ticketsOpened: count('SELECT COUNT(*) AS c FROM tickets WHERE guild_id = ? AND created_at >= ? AND created_at < ?', guildId, from, to),
    ticketsClosed: count("SELECT COUNT(*) AS c FROM tickets WHERE guild_id = ? AND status = 'closed' AND closed_at >= ? AND closed_at < ?", guildId, from, to),
    modCases: count('SELECT COUNT(*) AS c FROM mod_cases WHERE guild_id = ? AND created_at >= ? AND created_at < ?', guildId, from, to),
  };
}

function getMemberFlowByDay(guildId, from, to) {
  return db.prepare(`
    SELECT substr(created_at, 1, 10) AS day, event_type, COUNT(*) AS c
    FROM server_audit_log
    WHERE guild_id = ? AND event_type IN ('member_join','member_leave') AND created_at >= ? AND created_at < ?
    GROUP BY day, event_type
  `).all(guildId, from, to);
}
/** قضايا الإشراف لكل يوم ضمن [from,to). */
function getModCasesByDay(guildId, from, to) {
  return db.prepare(`
    SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS c FROM mod_cases
    WHERE guild_id = ? AND created_at >= ? AND created_at < ? GROUP BY day
  `).all(guildId, from, to);
}
/** قضايا لكل مشرف ضمن [from,to) (بدل تحميل 5000 قضية). */
function getModCaseCountsByModerator(guildId, from, to, limit = 15) {
  return db.prepare(`
    SELECT moderator_id AS staffId, COUNT(*) AS casesHandled FROM mod_cases
    WHERE guild_id = ? AND created_at >= ? AND created_at < ? GROUP BY moderator_id ORDER BY casesHandled DESC LIMIT ?
  `).all(guildId, from, to, limit);
}
/** نشاط يومي ضمن تواريخ [dayFrom, dayTo). */
function getDailyActivityBetween(guildId, dayFrom, dayTo) {
  return db.prepare('SELECT date, message_count, voice_minutes FROM daily_activity WHERE guild_id = ? AND date >= ? AND date < ? ORDER BY date').all(guildId, dayFrom, dayTo);
}

function markTempRoleExpired(id) {
  const result = db.prepare(`UPDATE temp_roles SET status = 'expired' WHERE id = ? AND status = 'active'`).run(id);
  return result.changes === 1;
}

function revokeTempRole(guildId, userId, roleId) {
  const result = db.prepare(`
    UPDATE temp_roles SET status = 'revoked' WHERE guild_id = ? AND user_id = ? AND role_id = ? AND status = 'active'
  `).run(guildId, userId, roleId);
  return result.changes > 0;
}

function getActiveTempRoles(guildId) {
  return db.prepare(`SELECT * FROM temp_roles WHERE guild_id = ? AND status = 'active' ORDER BY expires_at ASC`).all(guildId);
}

function addLevelRole(guildId, pointsRequired, roleId) {
  const result = db.prepare(`
    INSERT OR REPLACE INTO level_roles (guild_id, points_required, role_id) VALUES (?, ?, ?)
  `).run(guildId, pointsRequired, roleId);
  return result.lastInsertRowid;
}

function removeLevelRole(guildId, roleId) {
  const result = db.prepare('DELETE FROM level_roles WHERE guild_id = ? AND role_id = ?').run(guildId, roleId);
  return result.changes > 0;
}

function getLevelRoles(guildId) {
  return db.prepare('SELECT * FROM level_roles WHERE guild_id = ? ORDER BY points_required ASC').all(guildId);
}

function getEarnedLevelRoles(guildId, points) {
  return db.prepare('SELECT * FROM level_roles WHERE guild_id = ? AND points_required <= ? ORDER BY points_required ASC').all(guildId, points);
}

function addWarning(guildId, userId, moderatorId, reason) {
  const result = db.prepare(`
    INSERT INTO warnings (guild_id, user_id, moderator_id, reason) VALUES (?, ?, ?, ?)
  `).run(guildId, userId, moderatorId, reason || 'غير محدد');
  return result.lastInsertRowid;
}

function warningExpiryClause(expiryDays) {
  const days = Math.floor(Number(expiryDays));
  if (!Number.isFinite(days) || days <= 0) return { sql: '', params: [] };
  return { sql: " AND created_at >= datetime('now','localtime', ?)", params: [`-${days} days`] };
}

function getWarnings(guildId, userId, { activeOnly = true, expiryDays = 0 } = {}) {
  const expiry = activeOnly ? warningExpiryClause(expiryDays) : { sql: '', params: [] };
  const query = activeOnly
    ? `SELECT * FROM warnings WHERE guild_id = ? AND user_id = ? AND active = 1${expiry.sql} ORDER BY id DESC`
    : 'SELECT * FROM warnings WHERE guild_id = ? AND user_id = ? ORDER BY id DESC';
  return db.prepare(query).all(guildId, userId, ...expiry.params);
}

function getActiveWarningCount(guildId, userId, expiryDays = 0) {
  const expiry = warningExpiryClause(expiryDays);
  const row = db.prepare(`SELECT COUNT(*) AS c FROM warnings WHERE guild_id = ? AND user_id = ? AND active = 1${expiry.sql}`).get(guildId, userId, ...expiry.params);
  return row.c;
}

function removeWarning(warningId, guildId) {
  const result = db.prepare('UPDATE warnings SET active = 0 WHERE id = ? AND guild_id = ?').run(warningId, guildId);
  return result.changes > 0;
}

function clearWarnings(guildId, userId) {
  const result = db.prepare('UPDATE warnings SET active = 0 WHERE guild_id = ? AND user_id = ? AND active = 1').run(guildId, userId);
  return result.changes;
}

function getRecentWarnings(guildId, limit = 50) {
  return db.prepare('SELECT * FROM warnings WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

function logModAction(guildId, userId, moderatorId, actionType, reason = null, durationMs = null, meta = null) {
  const result = db.prepare(`
    INSERT INTO mod_actions (guild_id, user_id, moderator_id, action_type, reason, duration_ms, meta)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(guildId, userId, moderatorId, actionType, reason, durationMs, meta ? JSON.stringify(meta) : null);
  return result.lastInsertRowid;
}

function getRecentModActions(guildId, limit = 50) {
  return db.prepare('SELECT * FROM mod_actions WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit)
    .map(r => ({ ...r, meta: r.meta ? JSON.parse(r.meta) : null }));
}

function getModActionsForUser(guildId, userId, limit = 50) {
  return db.prepare('SELECT * FROM mod_actions WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT ?').all(guildId, userId, limit)
    .map(r => ({ ...r, meta: r.meta ? JSON.parse(r.meta) : null }));
}

function upsertInvite(code, guildId, inviterId, uses) {
  db.prepare(`
    INSERT INTO invites (code, guild_id, inviter_id, uses) VALUES (?, ?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET uses = excluded.uses, inviter_id = COALESCE(excluded.inviter_id, invites.inviter_id)
  `).run(code, guildId, inviterId, uses || 0);
}

function deleteInvite(code) {
  db.prepare('DELETE FROM invites WHERE code = ?').run(code);
}

function getGuildInvites(guildId) {
  return db.prepare('SELECT * FROM invites WHERE guild_id = ?').all(guildId);
}

function recordInviteJoin(guildId, userId, inviterId, inviteCode) {
  db.prepare(`
    INSERT INTO invite_joins (guild_id, user_id, inviter_id, invite_code) VALUES (?, ?, ?, ?)
  `).run(guildId, userId, inviterId, inviteCode);
}

function getInviteLeaderboard(guildId, limit = 25) {
  return db.prepare(`
    SELECT inviter_id, COUNT(*) AS invite_count
    FROM invite_joins
    WHERE guild_id = ? AND inviter_id IS NOT NULL
    GROUP BY inviter_id
    ORDER BY invite_count DESC
    LIMIT ?
  `).all(guildId, limit);
}

function getInviteCountForUser(guildId, userId) {
  const row = db.prepare('SELECT COUNT(*) AS c FROM invite_joins WHERE guild_id = ? AND inviter_id = ?').get(guildId, userId);
  return row.c;
}

function saveTicketTranscript(ticketId, guildId, content) {
  db.prepare(`
    INSERT INTO ticket_transcripts (ticket_id, guild_id, content) VALUES (?, ?, ?)
    ON CONFLICT(ticket_id) DO UPDATE SET content = excluded.content
  `).run(ticketId, guildId, content);
}

function getTicketTranscript(ticketId) {
  return db.prepare('SELECT * FROM ticket_transcripts WHERE ticket_id = ?').get(ticketId) || null;
}

function addWebhookRelay(guildId, url, events, label) {
  const result = db.prepare(`
    INSERT INTO webhook_relays (guild_id, url, events, label) VALUES (?, ?, ?, ?)
  `).run(guildId, url, JSON.stringify(events || []), label || null);
  return result.lastInsertRowid;
}

function removeWebhookRelay(id, guildId) {
  const result = db.prepare('DELETE FROM webhook_relays WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function toggleWebhookRelay(id, guildId, enabled) {
  db.prepare('UPDATE webhook_relays SET enabled = ? WHERE id = ? AND guild_id = ?').run(enabled ? 1 : 0, id, guildId);
}

function getWebhookRelays(guildId) {
  return db.prepare('SELECT * FROM webhook_relays WHERE guild_id = ?').all(guildId)
    .map(r => ({ ...r, events: JSON.parse(r.events || '[]') }));
}

function getActiveWebhookRelaysForEvent(guildId, eventType) {
  return getWebhookRelays(guildId).filter(r => r.enabled && (r.events.length === 0 || r.events.includes(eventType)));
}

function recordWebhookRelayAttempt(id, { success, error = null } = {}) {
  if (success) {
    db.prepare(`
      UPDATE webhook_relays SET
        last_checked_at = datetime('now','localtime'),
        last_success_at = datetime('now','localtime'),
        consecutive_failures = 0,
        total_checks = total_checks + 1
      WHERE id = ?
    `).run(id);
  } else {
    db.prepare(`
      UPDATE webhook_relays SET
        last_checked_at = datetime('now','localtime'),
        last_error = ?,
        last_error_at = datetime('now','localtime'),
        consecutive_failures = consecutive_failures + 1,
        total_checks = total_checks + 1,
        total_failures = total_failures + 1
      WHERE id = ?
    `).run(String(error || 'خطأ غير معروف').slice(0, 500), id);
  }
}

function getGuildIntegrationsHealth(guildId) {
  const maskUrl = (url) => {
    try { return new URL(url).hostname; } catch { return '—'; }
  };

  const rss = db.prepare('SELECT * FROM rss_feeds WHERE guild_id = ?').all(guildId)
    .map(r => ({ ...r, type: 'rss', name: r.label || maskUrl(r.feed_url), detail: maskUrl(r.feed_url) }));

  const streams = db.prepare('SELECT * FROM stream_watchers WHERE guild_id = ?').all(guildId)
    .map(r => ({ ...r, type: 'stream', name: r.channel_handle, detail: r.platform }));

  const webhooks = db.prepare('SELECT * FROM webhook_relays WHERE guild_id = ?').all(guildId)
    .map(r => ({ ...r, type: 'webhook', name: r.label || maskUrl(r.url), detail: maskUrl(r.url), events: JSON.parse(r.events || '[]') }));

  return { rss, streams, webhooks };
}

function getFleetIntegrationsHealthSummary() {
  const summarize = (table) => db.prepare(`
    SELECT
      guild_id,
      COUNT(*) AS total,
      SUM(CASE WHEN consecutive_failures >= 3 THEN 1 ELSE 0 END) AS failing_count
    FROM ${table}
    GROUP BY guild_id
  `).all();

  const merged = new Map();
  const apply = (rows, key) => {
    for (const row of rows) {
      if (!merged.has(row.guild_id)) merged.set(row.guild_id, { guild_id: row.guild_id, rss: 0, rssFailing: 0, streams: 0, streamsFailing: 0, webhooks: 0, webhooksFailing: 0 });
      const entry = merged.get(row.guild_id);
      entry[key] = row.total;
      entry[`${key}Failing`] = row.failing_count;
    }
  };
  apply(summarize('rss_feeds'), 'rss');
  apply(summarize('stream_watchers'), 'streams');
  apply(summarize('webhook_relays'), 'webhooks');

  return [...merged.values()].sort((a, b) => a.guild_id.localeCompare(b.guild_id));
}

const ALL_AUDIT_EVENTS = [
  'member_join', 'member_leave', 'message_delete', 'message_edit',
  'channel_create', 'channel_delete', 'channel_update',
  'role_create', 'role_delete', 'role_update', 'ban_add', 'ban_remove',
  'dashboard_action',
];

function logServerEvent(guildId, eventType, actorId, targetId, details = null) {
  db.prepare(`
    INSERT INTO server_audit_log (guild_id, event_type, actor_id, target_id, details) VALUES (?, ?, ?, ?, ?)
  `).run(guildId, eventType, actorId || null, targetId || null, details ? JSON.stringify(details) : null);
}

function getServerAuditLog(guildId, { eventType = null, limit = 100 } = {}) {
  const rows = eventType
    ? db.prepare('SELECT * FROM server_audit_log WHERE guild_id = ? AND event_type = ? ORDER BY id DESC LIMIT ?').all(guildId, eventType, limit)
    : db.prepare('SELECT * FROM server_audit_log WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
  return rows.map(r => ({ ...r, details: r.details ? JSON.parse(r.details) : null }));
}

function getAuditLogSettings(guildId) {
  const s = getGuildSettings(guildId) || {};
  let events = ALL_AUDIT_EVENTS;
  if (s.audit_log_events) {
    try { events = JSON.parse(s.audit_log_events); } catch { /* استخدم الافتراضي */ }
  }
  return { channelId: s.audit_log_channel_id || null, enabledEvents: events };
}

function setAuditLogSettings(guildId, { channelId, enabledEvents } = {}) {
  const existing = getGuildSettings(guildId) || {};
  db.prepare(`
    INSERT INTO guild_settings (guild_id, audit_log_channel_id, audit_log_events, updated_at)
    VALUES (?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET
      audit_log_channel_id = excluded.audit_log_channel_id,
      audit_log_events = excluded.audit_log_events,
      updated_at = excluded.updated_at
  `).run(
    guildId,
    channelId !== undefined ? (channelId || null) : (existing.audit_log_channel_id ?? null),
    enabledEvents !== undefined ? JSON.stringify(enabledEvents) : (existing.audit_log_events ?? null),
  );
}

function getConfigOverride(guildId, key) {
  const row = db.prepare('SELECT value FROM config_overrides WHERE guild_id = ? AND key = ?').get(guildId, key);
  if (!row) return undefined;
  try { return JSON.parse(row.value); } catch { return row.value; }
}

function setConfigOverride(guildId, key, value) {
  db.prepare(`
    INSERT INTO config_overrides (guild_id, key, value, updated_at) VALUES (?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(guildId, key, JSON.stringify(value));
}

function clearConfigOverride(guildId, key) {
  db.prepare('DELETE FROM config_overrides WHERE guild_id = ? AND key = ?').run(guildId, key);
}

function getAllConfigOverrides(guildId) {
  const rows = db.prepare('SELECT key, value FROM config_overrides WHERE guild_id = ?').all(guildId);
  const map = {};
  for (const r of rows) {
    try { map[r.key] = JSON.parse(r.value); } catch { map[r.key] = r.value; }
  }
  return map;
}

function getPromotionTiers(guildId) {
  return db.prepare('SELECT name, role_id, points_required FROM promotion_tiers WHERE guild_id = ? ORDER BY position ASC').all(guildId);
}

function setPromotionTiers(guildId, tiers) {
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM promotion_tiers WHERE guild_id = ?').run(guildId);
    const insert = db.prepare('INSERT INTO promotion_tiers (guild_id, position, name, role_id, points_required) VALUES (?, ?, ?, ?, ?)');
    tiers.forEach((t, i) => insert.run(guildId, i, t.name, t.role_id, t.points_required === undefined ? 0 : t.points_required));
  });
  tx();
}

function createPanel(guildId, name, createdBy) {
  const result = db.prepare(`
    INSERT INTO panels (guild_id, name, created_by) VALUES (?, ?, ?)
  `).run(guildId, name, createdBy);
  return result.lastInsertRowid;
}

function getPanel(id) {
  return db.prepare('SELECT * FROM panels WHERE id = ?').get(id);
}

function getGuildPanels(guildId) {
  return db.prepare('SELECT * FROM panels WHERE guild_id = ? ORDER BY id DESC').all(guildId);
}

function updatePanel(id, fields) {
  const allowed = ['name', 'title', 'description', 'color', 'footer', 'image_url', 'thumbnail_url', 'channel_id', 'message_id'];
  const sets = [];
  const values = [];
  for (const key of allowed) {
    if (fields[key] !== undefined) { sets.push(`${key} = ?`); values.push(fields[key]); }
  }
  if (sets.length === 0) return;
  sets.push(`updated_at = datetime('now','localtime')`);
  values.push(id);
  db.prepare(`UPDATE panels SET ${sets.join(', ')} WHERE id = ?`).run(...values);
}

function deletePanel(id, guildId) {
  return db.transaction(() => {
    const owned = db.prepare('SELECT 1 FROM panels WHERE id = ? AND guild_id = ?').get(id, guildId);
    if (!owned) return false;
    db.prepare('DELETE FROM panel_buttons WHERE panel_id = ?').run(id);
    return db.prepare('DELETE FROM panels WHERE id = ? AND guild_id = ?').run(id, guildId).changes > 0;
  })();
}

function addPanelButton(panelId, { label, emoji, style, actionType, actionValue, position }) {
  const result = db.prepare(`
    INSERT INTO panel_buttons (panel_id, label, emoji, style, action_type, action_value, position)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(panelId, label, emoji || null, style || 'Primary', actionType, actionValue || null, position || 0);
  return result.lastInsertRowid;
}

function removePanelButton(id, panelId) {
  const result = db.prepare('DELETE FROM panel_buttons WHERE id = ? AND panel_id = ?').run(id, panelId);
  return result.changes > 0;
}

function getPanelButtons(panelId) {
  return db.prepare('SELECT * FROM panel_buttons WHERE panel_id = ? ORDER BY position, id').all(panelId);
}

function getPanelButton(id) {
  return db.prepare('SELECT * FROM panel_buttons WHERE id = ?').get(id);
}

function addCustomAutomodRule(guildId, ruleType, config, action, timeoutMs, exemptRoleIds = []) {
  const result = db.prepare(`
    INSERT INTO automod_custom_rules (guild_id, rule_type, config, action, timeout_ms, exempt_role_ids)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(guildId, ruleType, JSON.stringify(config || {}), action, timeoutMs || null, JSON.stringify(exemptRoleIds));
  return result.lastInsertRowid;
}

function updateCustomAutomodRule(id, guildId, fields) {
  const existing = db.prepare('SELECT * FROM automod_custom_rules WHERE id = ? AND guild_id = ?').get(id, guildId);
  if (!existing) return false;
  db.prepare(`
    UPDATE automod_custom_rules SET enabled = ?, config = ?, action = ?, timeout_ms = ?, exempt_role_ids = ?
    WHERE id = ? AND guild_id = ?
  `).run(
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : existing.enabled,
    fields.config !== undefined ? JSON.stringify(fields.config) : existing.config,
    fields.action !== undefined ? fields.action : existing.action,
    fields.timeoutMs !== undefined ? fields.timeoutMs : existing.timeout_ms,
    fields.exemptRoleIds !== undefined ? JSON.stringify(fields.exemptRoleIds) : existing.exempt_role_ids,
    id, guildId,
  );
  return true;
}

/** عدّاد مرات تفعيل القاعدة (معلومة للوحة). مقيّد بالسيرفر. */
function recordCustomAutomodHit(id, guildId) {
  return db.prepare("UPDATE automod_custom_rules SET hit_count = hit_count + 1, last_hit_at = datetime('now','localtime') WHERE id = ? AND guild_id = ?").run(id, guildId).changes === 1;
}

function countCustomAutomodRules(guildId) {
  return db.prepare('SELECT COUNT(*) AS c FROM automod_custom_rules WHERE guild_id = ?').get(guildId).c;
}

function removeCustomAutomodRule(id, guildId) {
  const result = db.prepare('DELETE FROM automod_custom_rules WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function getCustomAutomodRules(guildId, { enabledOnly = false } = {}) {
  const rows = enabledOnly
    ? db.prepare('SELECT * FROM automod_custom_rules WHERE guild_id = ? AND enabled = 1').all(guildId)
    : db.prepare('SELECT * FROM automod_custom_rules WHERE guild_id = ? ORDER BY id DESC').all(guildId);
  return rows.map(r => ({
    ...r,
    config: r.config ? JSON.parse(r.config) : {},
    exempt_role_ids: r.exempt_role_ids ? JSON.parse(r.exempt_role_ids) : [],
  }));
}

function setAfk(guildId, userId, reason) {
  db.prepare(`
    INSERT INTO afk_status (guild_id, user_id, reason) VALUES (?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET reason = excluded.reason, started_at = datetime('now','localtime')
  `).run(guildId, userId, reason || 'غير متواجد');
}

function getAfk(guildId, userId) {
  return db.prepare('SELECT * FROM afk_status WHERE guild_id = ? AND user_id = ?').get(guildId, userId) || null;
}

function clearAfk(guildId, userId) {
  const result = db.prepare('DELETE FROM afk_status WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
  return result.changes > 0;
}

function addReminder(guildId, userId, channelId, message, remindAtIso) {
  const result = db.prepare(`
    INSERT INTO reminders (guild_id, user_id, channel_id, message, remind_at) VALUES (?, ?, ?, ?, ?)
  `).run(guildId, userId, channelId, message, remindAtIso);
  return result.lastInsertRowid;
}

function getDueReminders(nowIso) {
  return db.prepare('SELECT * FROM reminders WHERE fired = 0 AND remind_at <= ?').all(nowIso);
}

function markReminderFired(id) {
  db.prepare('UPDATE reminders SET fired = 1 WHERE id = ?').run(id);
}

function getUserReminders(guildId, userId) {
  return db.prepare('SELECT * FROM reminders WHERE guild_id = ? AND user_id = ? AND fired = 0 ORDER BY remind_at').all(guildId, userId);
}

function cancelReminder(id, userId) {
  const result = db.prepare('DELETE FROM reminders WHERE id = ? AND user_id = ? AND fired = 0').run(id, userId);
  return result.changes > 0;
}

function getAntiRaidSettings(guildId) {
  const s = getGuildSettings(guildId) || {};
  return {
    enabled: !!s.antiraid_enabled,
    joinThreshold: s.antiraid_join_threshold ?? 10,
    windowSeconds: s.antiraid_window_seconds ?? 10,
    minAccountAgeHours: s.antiraid_min_account_age_hours ?? 0,
    action: s.antiraid_action || 'lockdown',
  };
}

function setAntiRaidSettings(guildId, { enabled, joinThreshold, windowSeconds, minAccountAgeHours, action } = {}) {
  const existing = getGuildSettings(guildId) || {};
  db.prepare(`
    INSERT INTO guild_settings (guild_id, antiraid_enabled, antiraid_join_threshold, antiraid_window_seconds, antiraid_min_account_age_hours, antiraid_action, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET
      antiraid_enabled = excluded.antiraid_enabled,
      antiraid_join_threshold = excluded.antiraid_join_threshold,
      antiraid_window_seconds = excluded.antiraid_window_seconds,
      antiraid_min_account_age_hours = excluded.antiraid_min_account_age_hours,
      antiraid_action = excluded.antiraid_action,
      updated_at = excluded.updated_at
  `).run(
    guildId,
    enabled !== undefined ? (enabled ? 1 : 0) : (existing.antiraid_enabled ?? 0),
    joinThreshold !== undefined ? joinThreshold : (existing.antiraid_join_threshold ?? 10),
    windowSeconds !== undefined ? windowSeconds : (existing.antiraid_window_seconds ?? 10),
    minAccountAgeHours !== undefined ? minAccountAgeHours : (existing.antiraid_min_account_age_hours ?? 0),
    action !== undefined ? action : (existing.antiraid_action ?? 'lockdown'),
  );
}

function logRaidIncident(guildId, joinCount, windowSeconds, actionTaken) {
  db.prepare(`
    INSERT INTO raid_incidents (guild_id, join_count, window_seconds, action_taken) VALUES (?, ?, ?, ?)
  `).run(guildId, joinCount, windowSeconds, actionTaken);
}

function getRecentRaidIncidents(guildId, limit = 20) {
  return db.prepare('SELECT * FROM raid_incidents WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

function getVerificationSettings(guildId) {
  const row = db.prepare('SELECT * FROM verification_settings WHERE guild_id = ?').get(guildId);
  return row || {
    guild_id: guildId, enabled: 0, channel_id: null, message_id: null,
    verified_role_id: null, unverified_role_id: null, min_account_age_hours: 0,
    welcome_text: 'اضغط الزر بالأسفل للتوثيق والوصول لباقي السيرفر ✅',
  };
}

function setVerificationSettings(guildId, fields) {
  const existing = getVerificationSettings(guildId);
  db.prepare(`
    INSERT INTO verification_settings (guild_id, enabled, channel_id, message_id, verified_role_id, unverified_role_id, min_account_age_hours, welcome_text, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET
      enabled = excluded.enabled,
      channel_id = excluded.channel_id,
      message_id = excluded.message_id,
      verified_role_id = excluded.verified_role_id,
      unverified_role_id = excluded.unverified_role_id,
      min_account_age_hours = excluded.min_account_age_hours,
      welcome_text = excluded.welcome_text,
      updated_at = excluded.updated_at
  `).run(
    guildId,
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : (existing.enabled ?? 0),
    fields.channelId !== undefined ? fields.channelId : existing.channel_id,
    fields.messageId !== undefined ? fields.messageId : existing.message_id,
    fields.verifiedRoleId !== undefined ? fields.verifiedRoleId : existing.verified_role_id,
    fields.unverifiedRoleId !== undefined ? fields.unverifiedRoleId : existing.unverified_role_id,
    fields.minAccountAgeHours !== undefined ? fields.minAccountAgeHours : (existing.min_account_age_hours ?? 0),
    fields.welcomeText !== undefined ? fields.welcomeText : existing.welcome_text,
  );
}

function getConfessionSettings(guildId) {
  const row = db.prepare('SELECT * FROM confession_settings WHERE guild_id = ?').get(guildId);
  return row || { guild_id: guildId, enabled: 0, channel_id: null, mod_log_channel_id: null, cooldown_seconds: 300 };
}

function setConfessionSettings(guildId, fields) {
  const existing = getConfessionSettings(guildId);
  db.prepare(`
    INSERT INTO confession_settings (guild_id, enabled, channel_id, mod_log_channel_id, cooldown_seconds, updated_at)
    VALUES (?, ?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET
      enabled = excluded.enabled, channel_id = excluded.channel_id,
      mod_log_channel_id = excluded.mod_log_channel_id, cooldown_seconds = excluded.cooldown_seconds,
      updated_at = excluded.updated_at
  `).run(
    guildId,
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : (existing.enabled ?? 0),
    fields.channelId !== undefined ? fields.channelId : existing.channel_id,
    fields.modLogChannelId !== undefined ? fields.modLogChannelId : existing.mod_log_channel_id,
    fields.cooldownSeconds !== undefined ? fields.cooldownSeconds : (existing.cooldown_seconds ?? 300),
  );
}

function addConfession(guildId, userId, content) {
  const result = db.prepare('INSERT INTO confessions (guild_id, user_id, content) VALUES (?, ?, ?)').run(guildId, userId, content);
  return result.lastInsertRowid;
}

function setConfessionMessage(id, messageId) {
  db.prepare('UPDATE confessions SET message_id = ? WHERE id = ?').run(messageId, id);
}

function getLastConfessionTime(guildId, userId) {
  const row = db.prepare('SELECT created_at FROM confessions WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1').get(guildId, userId);
  return row ? row.created_at : null;
}

function getRecentConfessions(guildId, limit = 30) {
  return db.prepare('SELECT * FROM confessions WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

function addScheduledAnnouncement(guildId, { channelId, title, description, color, sendAt, repeatRule, createdBy }) {
  const result = db.prepare(`
    INSERT INTO scheduled_announcements (guild_id, channel_id, title, description, color, send_at, repeat_rule, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(guildId, channelId, title || null, description, color || '5865F2', sendAt, repeatRule || null, createdBy || null);
  return result.lastInsertRowid;
}

function getDueAnnouncements(nowIso) {
  return db.prepare('SELECT * FROM scheduled_announcements WHERE sent = 0 AND send_at <= ?').all(nowIso);
}

function markAnnouncementSent(id) {
  db.prepare('UPDATE scheduled_announcements SET sent = 1 WHERE id = ?').run(id);
}

function rescheduleAnnouncement(id, nextSendAtIso) {
  db.prepare('UPDATE scheduled_announcements SET send_at = ?, sent = 0 WHERE id = ?').run(nextSendAtIso, id);
}

function getGuildAnnouncements(guildId) {
  return db.prepare('SELECT * FROM scheduled_announcements WHERE guild_id = ? ORDER BY send_at').all(guildId);
}

function deleteScheduledAnnouncement(id, guildId) {
  const result = db.prepare('DELETE FROM scheduled_announcements WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function getSlowmodeAutomation(guildId) {
  const row = db.prepare('SELECT * FROM slowmode_automation WHERE guild_id = ?').get(guildId);
  return row || {
    guild_id: guildId, enabled: 0, msg_threshold: 8, window_seconds: 10,
    slowmode_seconds: 10, revert_after_seconds: 300,
  };
}

function setSlowmodeAutomation(guildId, fields) {
  const existing = getSlowmodeAutomation(guildId);
  db.prepare(`
    INSERT INTO slowmode_automation (guild_id, enabled, msg_threshold, window_seconds, slowmode_seconds, revert_after_seconds, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET
      enabled = excluded.enabled, msg_threshold = excluded.msg_threshold, window_seconds = excluded.window_seconds,
      slowmode_seconds = excluded.slowmode_seconds, revert_after_seconds = excluded.revert_after_seconds,
      updated_at = excluded.updated_at
  `).run(
    guildId,
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : (existing.enabled ?? 0),
    fields.msgThreshold !== undefined ? fields.msgThreshold : existing.msg_threshold,
    fields.windowSeconds !== undefined ? fields.windowSeconds : existing.window_seconds,
    fields.slowmodeSeconds !== undefined ? fields.slowmodeSeconds : existing.slowmode_seconds,
    fields.revertAfterSeconds !== undefined ? fields.revertAfterSeconds : existing.revert_after_seconds,
  );
}

function createModCase(guildId, actionType, userId, moderatorId, reason, referenceId) {
  const row = db.prepare('SELECT MAX(case_number) AS maxNum FROM mod_cases WHERE guild_id = ?').get(guildId);
  const nextNumber = (row?.maxNum || 0) + 1;
  db.prepare(`
    INSERT INTO mod_cases (case_number, guild_id, action_type, user_id, moderator_id, reason, reference_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(nextNumber, guildId, actionType, userId, moderatorId, reason || null, referenceId || null);
  return nextNumber;
}

function getModCase(guildId, caseNumber) {
  return db.prepare('SELECT * FROM mod_cases WHERE guild_id = ? AND case_number = ?').get(guildId, caseNumber);
}

function updateModCaseReason(guildId, caseNumber, reason) {
  const result = db.prepare('UPDATE mod_cases SET reason = ? WHERE guild_id = ? AND case_number = ?').run(reason, guildId, caseNumber);
  return result.changes > 0;
}

function getRecentModCases(guildId, limit = 50) {
  return db.prepare('SELECT * FROM mod_cases WHERE guild_id = ? ORDER BY case_number DESC LIMIT ?').all(guildId, limit);
}

function getModActionsByType(guildId, days = 30) {
  return db.prepare(`
    SELECT action_type AS label, COUNT(*) AS value
    FROM mod_cases
    WHERE guild_id = ? AND created_at >= datetime('now', 'localtime', ?)
    GROUP BY action_type
    ORDER BY value DESC
  `).all(guildId, `-${days} days`);
}

function getPointsDistribution(guildId) {
  const buckets = [
    { label: '0', min: 0, max: 0 },
    { label: '1-99', min: 1, max: 99 },
    { label: '100-499', min: 100, max: 499 },
    { label: '500-999', min: 500, max: 999 },
    { label: '1000-4999', min: 1000, max: 4999 },
    { label: '5000+', min: 5000, max: Infinity },
  ];
  const users = db.prepare('SELECT points FROM users WHERE guild_id = ?').all(guildId);
  return buckets.map((b) => ({
    label: b.label,
    value: users.filter((u) => u.points >= b.min && u.points <= b.max).length,
  }));
}

function getUserModCases(guildId, userId, limit = 50) {
  return db.prepare('SELECT * FROM mod_cases WHERE guild_id = ? AND user_id = ? ORDER BY case_number DESC LIMIT ?').all(guildId, userId, limit);
}

function saveServerBackup(guildId, label, snapshot, createdBy) {
  const result = db.prepare(`
    INSERT INTO server_backups (guild_id, label, snapshot, created_by) VALUES (?, ?, ?, ?)
  `).run(guildId, label || null, JSON.stringify(snapshot), createdBy || null);
  return result.lastInsertRowid;
}

function getServerBackup(id) {
  const row = db.prepare('SELECT * FROM server_backups WHERE id = ?').get(id);
  if (!row) return null;
  return { ...row, snapshot: JSON.parse(row.snapshot) };
}

function getGuildBackups(guildId) {
  return db.prepare('SELECT id, guild_id, label, created_by, created_at FROM server_backups WHERE guild_id = ? ORDER BY id DESC').all(guildId);
}

function deleteServerBackup(id, guildId) {
  const result = db.prepare('DELETE FROM server_backups WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function addApiKey(guildId, keyHash, label, scopes, createdBy) {
  const result = db.prepare(`
    INSERT INTO api_keys (guild_id, key_hash, label, scopes, created_by) VALUES (?, ?, ?, ?, ?)
  `).run(guildId, keyHash, label || null, JSON.stringify(scopes || ['read']), createdBy || null);
  return result.lastInsertRowid;
}

function getApiKeyByHash(keyHash) {
  const row = db.prepare('SELECT * FROM api_keys WHERE key_hash = ? AND revoked = 0').get(keyHash);
  if (!row) return null;
  return { ...row, scopes: JSON.parse(row.scopes) };
}

function touchApiKeyUsage(id) {
  db.prepare(`UPDATE api_keys SET last_used_at = datetime('now','localtime') WHERE id = ?`).run(id);
}

function getGuildApiKeys(guildId) {
  return db.prepare('SELECT id, guild_id, label, scopes, created_by, last_used_at, revoked, created_at FROM api_keys WHERE guild_id = ? ORDER BY id DESC').all(guildId)
    .map(r => ({ ...r, scopes: JSON.parse(r.scopes) }));
}

function revokeApiKey(id, guildId) {
  const result = db.prepare('UPDATE api_keys SET revoked = 1 WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function addStreamWatcher(guildId, platform, channelHandle, announceChannelId, roleId, messageTemplate) {
  const result = db.prepare(`
    INSERT INTO stream_watchers (guild_id, platform, channel_handle, announce_channel_id, role_id, message_template)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(guildId, platform, channelHandle, announceChannelId, roleId || null, messageTemplate || '🔴 {streamer} بث الحين! {url}');
  return result.lastInsertRowid;
}

function getGuildStreamWatchers(guildId) {
  return db.prepare('SELECT * FROM stream_watchers WHERE guild_id = ?').all(guildId);
}

function getAllStreamWatchers() {
  return db.prepare('SELECT * FROM stream_watchers').all();
}

function setStreamWatcherLiveState(id, isLive, lastLiveId) {
  db.prepare('UPDATE stream_watchers SET is_live = ?, last_live_id = ? WHERE id = ?').run(isLive ? 1 : 0, lastLiveId || null, id);
}

function removeStreamWatcher(id, guildId) {
  const result = db.prepare('DELETE FROM stream_watchers WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function recordStreamWatcherCheck(id, { success, error = null } = {}) {
  if (success) {
    db.prepare(`
      UPDATE stream_watchers SET
        last_checked_at = datetime('now','localtime'),
        last_success_at = datetime('now','localtime'),
        consecutive_failures = 0,
        total_checks = total_checks + 1
      WHERE id = ?
    `).run(id);
  } else {
    db.prepare(`
      UPDATE stream_watchers SET
        last_checked_at = datetime('now','localtime'),
        last_error = ?,
        last_error_at = datetime('now','localtime'),
        consecutive_failures = consecutive_failures + 1,
        total_checks = total_checks + 1,
        total_failures = total_failures + 1
      WHERE id = ?
    `).run(String(error || 'خطأ غير معروف').slice(0, 500), id);
  }
}

function addRssFeed(guildId, feedUrl, channelId, label) {
  const result = db.prepare(`
    INSERT INTO rss_feeds (guild_id, feed_url, channel_id, label) VALUES (?, ?, ?, ?)
  `).run(guildId, feedUrl, channelId, label || null);
  return result.lastInsertRowid;
}

function getGuildRssFeeds(guildId) {
  return db.prepare('SELECT * FROM rss_feeds WHERE guild_id = ?').all(guildId);
}

function getAllEnabledRssFeeds() {
  return db.prepare('SELECT * FROM rss_feeds WHERE enabled = 1').all();
}

function setRssFeedLastItem(id, guid) {
  db.prepare('UPDATE rss_feeds SET last_item_guid = ? WHERE id = ?').run(guid, id);
}

function toggleRssFeed(id, guildId, enabled) {
  db.prepare('UPDATE rss_feeds SET enabled = ? WHERE id = ? AND guild_id = ?').run(enabled ? 1 : 0, id, guildId);
}

function removeRssFeed(id, guildId) {
  const result = db.prepare('DELETE FROM rss_feeds WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function recordRssFeedCheck(id, { success, error = null } = {}) {
  if (success) {
    db.prepare(`
      UPDATE rss_feeds SET
        last_checked_at = datetime('now','localtime'),
        last_success_at = datetime('now','localtime'),
        consecutive_failures = 0,
        total_checks = total_checks + 1
      WHERE id = ?
    `).run(id);
  } else {
    db.prepare(`
      UPDATE rss_feeds SET
        last_checked_at = datetime('now','localtime'),
        last_error = ?,
        last_error_at = datetime('now','localtime'),
        consecutive_failures = consecutive_failures + 1,
        total_checks = total_checks + 1,
        total_failures = total_failures + 1
      WHERE id = ?
    `).run(String(error || 'خطأ غير معروف').slice(0, 500), id);
  }
}

function addStaffNote(guildId, userId, authorId, content) {
  const result = db.prepare(`
    INSERT INTO staff_notes (guild_id, user_id, author_id, content) VALUES (?, ?, ?, ?)
  `).run(guildId, userId, authorId, content);
  return result.lastInsertRowid;
}

function getStaffNotes(guildId, userId) {
  return db.prepare('SELECT * FROM staff_notes WHERE guild_id = ? AND user_id = ? ORDER BY id DESC').all(guildId, userId);
}

function removeStaffNote(id, guildId) {
  const result = db.prepare('DELETE FROM staff_notes WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function addToWatchlist(guildId, userId, reason, addedBy) {
  db.prepare(`
    INSERT INTO watchlist (guild_id, user_id, reason, added_by) VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET reason = excluded.reason, added_by = excluded.added_by, created_at = datetime('now','localtime')
  `).run(guildId, userId, reason || null, addedBy);
}

function removeFromWatchlist(guildId, userId) {
  const result = db.prepare('DELETE FROM watchlist WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
  return result.changes > 0;
}

function isOnWatchlist(guildId, userId) {
  return !!db.prepare('SELECT 1 FROM watchlist WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
}

function getWatchlist(guildId) {
  return db.prepare('SELECT * FROM watchlist WHERE guild_id = ? ORDER BY created_at DESC').all(guildId);
}

function createRedeemCode(guildId, code, points, maxUses, expiresAt, createdBy) {
  const result = db.prepare(`
    INSERT INTO redeem_codes (guild_id, code, points, max_uses, expires_at, created_by) VALUES (?, ?, ?, ?, ?, ?)
  `).run(guildId, code.toUpperCase(), points, maxUses || 1, expiresAt || null, createdBy);
  return result.lastInsertRowid;
}

function getRedeemCode(guildId, code) {
  return db.prepare('SELECT * FROM redeem_codes WHERE guild_id = ? AND code = ?').get(guildId, code.toUpperCase());
}

const REDEEM_EXHAUSTED = Symbol('redeem_exhausted');

function redeemCode(codeId, userId) {
  const tx = db.transaction(() => {
    try {
      db.prepare('INSERT INTO redeem_code_uses (code_id, user_id) VALUES (?, ?)').run(codeId, userId);
    } catch (e) {
      if (e.code && e.code.startsWith('SQLITE_CONSTRAINT')) {
        return { ok: false, reason: 'already_used' };
      }
      throw e;
    }
    const result = db.prepare('UPDATE redeem_codes SET uses = uses + 1 WHERE id = ? AND uses < max_uses').run(codeId);
    if (result.changes === 0) throw REDEEM_EXHAUSTED; // يُرجع المعاملة كاملة (بما فيها الإدراج أعلاه)
    return { ok: true };
  });

  try {
    return tx();
  } catch (e) {
    if (e === REDEEM_EXHAUSTED) return { ok: false, reason: 'exhausted' };
    throw e;
  }
}

function getGuildRedeemCodes(guildId) {
  return db.prepare('SELECT * FROM redeem_codes WHERE guild_id = ? ORDER BY id DESC').all(guildId);
}

function deleteRedeemCode(id, guildId) {
  const result = db.prepare('DELETE FROM redeem_codes WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function addCannedResponse(guildId, tag, content, createdBy) {
  db.prepare(`
    INSERT INTO canned_responses (guild_id, tag, content, created_by) VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id, tag) DO UPDATE SET content = excluded.content
  `).run(guildId, tag.toLowerCase(), content, createdBy);
}

function getCannedResponse(guildId, tag) {
  return db.prepare('SELECT * FROM canned_responses WHERE guild_id = ? AND tag = ?').get(guildId, tag.toLowerCase());
}

function getGuildCannedResponses(guildId) {
  return db.prepare('SELECT * FROM canned_responses WHERE guild_id = ? ORDER BY tag').all(guildId);
}

function removeCannedResponse(id, guildId) {
  const result = db.prepare('DELETE FROM canned_responses WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function setStickyMessage(guildId, channelId, content) {
  const result = db.prepare(`
    INSERT INTO sticky_messages (guild_id, channel_id, content) VALUES (?, ?, ?)
    ON CONFLICT(channel_id) DO UPDATE SET content = excluded.content, enabled = 1
  `).run(guildId, channelId, content);
  return result.lastInsertRowid;
}

function getStickyMessage(channelId) {
  return db.prepare('SELECT * FROM sticky_messages WHERE channel_id = ? AND enabled = 1').get(channelId);
}

function updateStickyLastMessage(id, messageId) {
  db.prepare('UPDATE sticky_messages SET last_message_id = ? WHERE id = ?').run(messageId, id);
}

function getGuildStickyMessages(guildId) {
  return db.prepare('SELECT * FROM sticky_messages WHERE guild_id = ?').all(guildId);
}

function removeStickyMessage(id, guildId) {
  const result = db.prepare('DELETE FROM sticky_messages WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function addTicketDepartment(guildId, name, emoji, categoryId, staffRoleId) {
  const result = db.prepare(`
    INSERT INTO ticket_departments (guild_id, name, emoji, category_id, staff_role_id) VALUES (?, ?, ?, ?, ?)
  `).run(guildId, name, emoji || null, categoryId || null, staffRoleId || null);
  return result.lastInsertRowid;
}

function getGuildTicketDepartments(guildId) {
  return db.prepare('SELECT * FROM ticket_departments WHERE guild_id = ?').all(guildId);
}

function getTicketDepartment(id, guildId = null) {
  return db.prepare('SELECT * FROM ticket_departments WHERE id = ? AND (? IS NULL OR guild_id = ?)').get(id, guildId, guildId);
}

function removeTicketDepartment(id, guildId) {
  const result = db.prepare('DELETE FROM ticket_departments WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function setTicketDepartment(ticketId, departmentId) {
  db.prepare('UPDATE tickets SET department_id = ? WHERE id = ?').run(departmentId, ticketId);
}

function addTicketSurvey(ticketId, guildId, userId, rating, comment) {
  const result = db.prepare(`
    INSERT INTO ticket_surveys (ticket_id, guild_id, user_id, rating, comment)
    SELECT ?, ?, ?, ?, ?
    WHERE ? BETWEEN 1 AND 5
      AND EXISTS (SELECT 1 FROM tickets WHERE id = ? AND guild_id = ? AND user_id = ? AND status = 'closed')
      AND NOT EXISTS (SELECT 1 FROM ticket_surveys WHERE ticket_id = ? AND user_id = ?)
  `).run(ticketId, guildId, userId, rating, comment || null, rating, ticketId, guildId, userId, ticketId, userId);
  return result.changes === 1 ? Number(result.lastInsertRowid) : null;
}

function getGuildTicketSurveys(guildId, limit = 50) {
  return db.prepare('SELECT * FROM ticket_surveys WHERE guild_id = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

function getAverageTicketRating(guildId) {
  const row = db.prepare('SELECT AVG(rating) AS avg, COUNT(*) AS count FROM ticket_surveys WHERE guild_id = ?').get(guildId);
  return { average: row.avg ? Math.round(row.avg * 10) / 10 : null, count: row.count };
}

function getTicketRatingDistribution(guildId) {
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of db.prepare('SELECT rating, COUNT(*) AS n FROM ticket_surveys WHERE guild_id = ? GROUP BY rating').all(guildId)) {
    if (dist[r.rating] !== undefined) dist[r.rating] = r.n;
  }
  return dist;
}

function submitBanAppeal(guildId, userId, reason) {
  const result = db.prepare(`
    INSERT INTO ban_appeals (guild_id, user_id, reason) VALUES (?, ?, ?)
  `).run(guildId, userId, reason);
  return result.lastInsertRowid;
}

function getPendingBanAppeal(guildId, userId) {
  return db.prepare(`SELECT * FROM ban_appeals WHERE guild_id = ? AND user_id = ? AND status = 'pending'`).get(guildId, userId);
}

function getGuildBanAppeals(guildId, status = null) {
  return status
    ? db.prepare('SELECT * FROM ban_appeals WHERE guild_id = ? AND status = ? ORDER BY id DESC').all(guildId, status)
    : db.prepare('SELECT * FROM ban_appeals WHERE guild_id = ? ORDER BY id DESC').all(guildId);
}

function resolveBanAppeal(id, guildId, status, reviewedBy, reviewNote) {
  const result = db.prepare(`
    UPDATE ban_appeals SET status = ?, reviewed_by = ?, review_note = ?, reviewed_at = datetime('now','localtime')
    WHERE id = ? AND guild_id = ? AND status = 'pending'
  `).run(status, reviewedBy, reviewNote || null, id, guildId);
  return result.changes > 0;
}

function revertBanAppealClaim(id, guildId, reviewedBy) {
  const result = db.prepare(`
    UPDATE ban_appeals SET status = 'pending', reviewed_by = NULL, review_note = NULL, reviewed_at = NULL
    WHERE id = ? AND guild_id = ? AND status = 'approved' AND reviewed_by = ?
  `).run(id, guildId, reviewedBy);
  return result.changes > 0;
}

function getBanAppealById(id) {
  return db.prepare('SELECT * FROM ban_appeals WHERE id = ?').get(id);
}

function addStatusRotation(guildId, type, text) {
  const existingCount = db.prepare('SELECT COUNT(*) AS c FROM bot_status_rotation WHERE guild_id = ?').get(guildId).c;
  const result = db.prepare(`
    INSERT INTO bot_status_rotation (guild_id, type, text, position) VALUES (?, ?, ?, ?)
  `).run(guildId, type, text, existingCount);
  return result.lastInsertRowid;
}

function getStatusRotation(guildId) {
  return db.prepare('SELECT * FROM bot_status_rotation WHERE guild_id = ? ORDER BY position').all(guildId);
}

function removeStatusRotation(id, guildId) {
  const result = db.prepare('DELETE FROM bot_status_rotation WHERE id = ? AND guild_id = ?').run(id, guildId);
  return result.changes > 0;
}

function getMaintenanceMode(guildId) {
  const s = getGuildSettings(guildId) || {};
  return { enabled: !!s.maintenance_mode, message: s.maintenance_message || 'البوت قيد الصيانة حالياً — نرجع قريباً! 🛠️' };
}
function setMaintenanceMode(guildId, enabled, message) {
  const existing = getGuildSettings(guildId) || {};
  db.prepare(`
    INSERT INTO guild_settings (guild_id, maintenance_mode, maintenance_message, updated_at)
    VALUES (?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET
      maintenance_mode = excluded.maintenance_mode, maintenance_message = excluded.maintenance_message, updated_at = excluded.updated_at
  `).run(guildId, enabled ? 1 : 0, message !== undefined ? message : (existing.maintenance_message ?? 'البوت قيد الصيانة حالياً — نرجع قريباً! 🛠️'));
}

function getDashboardNotice(guildId) {
  const row = db.prepare('SELECT * FROM dashboard_notices WHERE guild_id = ?').get(guildId);
  return row || { guild_id: guildId, message: '', severity: 'info', enabled: 0 };
}

function setDashboardNotice(guildId, { message, severity, enabled }) {
  const existing = getDashboardNotice(guildId);
  const safeSeverity = ['info', 'warning', 'critical'].includes(severity) ? severity : 'info';
  db.prepare(`
    INSERT INTO dashboard_notices (guild_id, message, severity, enabled, updated_at)
    VALUES (?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET
      message = excluded.message, severity = excluded.severity, enabled = excluded.enabled, updated_at = excluded.updated_at
  `).run(guildId, message !== undefined ? message : existing.message, safeSeverity, enabled ? 1 : 0);
}

function isFeatureEnabled(guildId, featureKey) {
  const row = db.prepare('SELECT enabled FROM feature_flags WHERE guild_id = ? AND feature_key = ?').get(guildId, featureKey);
  return row ? !!row.enabled : true; // بلا صف = مفعّلة افتراضياً
}

function setFeatureFlag(guildId, featureKey, enabled) {
  db.prepare(`
    INSERT INTO feature_flags (guild_id, feature_key, enabled, updated_at)
    VALUES (?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id, feature_key) DO UPDATE SET
      enabled = excluded.enabled, updated_at = excluded.updated_at
  `).run(guildId, featureKey, enabled ? 1 : 0);
}

function getAllFeatureFlagStates(guildId) {
  const rows = db.prepare('SELECT feature_key, enabled FROM feature_flags WHERE guild_id = ?').all(guildId);
  const map = new Map(rows.map(r => [r.feature_key, !!r.enabled]));
  return map;
}

function getJoinToCreateSettings(guildId) {
  const row = db.prepare('SELECT * FROM join_to_create_settings WHERE guild_id = ?').get(guildId);
  return row || { guild_id: guildId, enabled: 0, trigger_channel_id: null, category_id: null, name_template: '🎧 روم {username}', user_limit: 0 };
}

function setJoinToCreateSettings(guildId, fields) {
  const existing = getJoinToCreateSettings(guildId);
  db.prepare(`
    INSERT INTO join_to_create_settings (guild_id, enabled, trigger_channel_id, category_id, name_template, user_limit, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET
      enabled = excluded.enabled, trigger_channel_id = excluded.trigger_channel_id, category_id = excluded.category_id,
      name_template = excluded.name_template, user_limit = excluded.user_limit, updated_at = excluded.updated_at
  `).run(
    guildId,
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : (existing.enabled ?? 0),
    fields.triggerChannelId !== undefined ? fields.triggerChannelId : existing.trigger_channel_id,
    fields.categoryId !== undefined ? fields.categoryId : existing.category_id,
    fields.nameTemplate !== undefined ? fields.nameTemplate : existing.name_template,
    fields.userLimit !== undefined ? fields.userLimit : (existing.user_limit ?? 0),
  );
}

function addTempVoiceChannel(channelId, guildId, ownerId) {
  db.prepare('INSERT INTO temp_voice_channels (channel_id, guild_id, owner_id) VALUES (?, ?, ?)').run(channelId, guildId, ownerId);
}

function isTempVoiceChannel(channelId) {
  return !!db.prepare('SELECT 1 FROM temp_voice_channels WHERE channel_id = ?').get(channelId);
}

function removeTempVoiceChannel(channelId) {
  db.prepare('DELETE FROM temp_voice_channels WHERE channel_id = ?').run(channelId);
}

function getModSettings(guildId) {
  const s = getGuildSettings(guildId) || {};
  return {
    modLogChannelId: s.mod_log_channel_id || null,
    textCommandsEnabled: s.text_commands_enabled === null || s.text_commands_enabled === undefined ? true : !!s.text_commands_enabled,
    textCommandPrefix: s.text_command_prefix || '!',
    inviteTrackingEnabled: s.invite_tracking_enabled === null || s.invite_tracking_enabled === undefined ? true : !!s.invite_tracking_enabled,
    suggestionCooldownSeconds: s.suggestion_cooldown_seconds === null || s.suggestion_cooldown_seconds === undefined ? 0 : s.suggestion_cooldown_seconds,
  };
}

function setModSettings(guildId, { modLogChannelId, textCommandsEnabled, textCommandPrefix, inviteTrackingEnabled, suggestionCooldownSeconds } = {}) {
  const existing = getGuildSettings(guildId) || {};
  db.prepare(`
    INSERT INTO guild_settings (guild_id, mod_log_channel_id, text_commands_enabled, text_command_prefix, invite_tracking_enabled, suggestion_cooldown_seconds, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(guild_id) DO UPDATE SET
      mod_log_channel_id = excluded.mod_log_channel_id,
      text_commands_enabled = excluded.text_commands_enabled,
      text_command_prefix = excluded.text_command_prefix,
      invite_tracking_enabled = excluded.invite_tracking_enabled,
      suggestion_cooldown_seconds = excluded.suggestion_cooldown_seconds,
      updated_at = excluded.updated_at
  `).run(
    guildId,
    modLogChannelId !== undefined ? (modLogChannelId || null) : (existing.mod_log_channel_id ?? null),
    textCommandsEnabled !== undefined ? (textCommandsEnabled ? 1 : 0) : (existing.text_commands_enabled ?? 1),
    textCommandPrefix !== undefined ? (textCommandPrefix || '!') : (existing.text_command_prefix ?? '!'),
    inviteTrackingEnabled !== undefined ? (inviteTrackingEnabled ? 1 : 0) : (existing.invite_tracking_enabled ?? 1),
    suggestionCooldownSeconds !== undefined ? (parseInt(suggestionCooldownSeconds, 10) || 0) : (existing.suggestion_cooldown_seconds ?? 0),
  );
}

function getUserAppearance(userId) {
  const row = db.prepare('SELECT prefs, theme, updated_at FROM user_appearance WHERE user_id = ?').get(String(userId));
  if (!row) return null;
  let prefs = null;
  try { prefs = JSON.parse(row.prefs); } catch { prefs = null; }
  return prefs ? { prefs, theme: row.theme, updatedAt: row.updated_at } : null;
}
function setUserAppearance(userId, prefsObj, theme, updatedAt) {
  const r = db.prepare(`
    INSERT INTO user_appearance (user_id, prefs, theme, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET prefs = excluded.prefs, theme = excluded.theme, updated_at = excluded.updated_at
    WHERE excluded.updated_at >= user_appearance.updated_at
  `).run(String(userId), JSON.stringify(prefsObj), String(theme), Math.floor(updatedAt));
  return r.changes === 1;
}
function deleteUserAppearance(userId) {
  return db.prepare('DELETE FROM user_appearance WHERE user_id = ?').run(String(userId)).changes;
}

module.exports = {
  db,
  getUserAppearance, setUserAppearance, deleteUserAppearance,
  claimAutomationBudget, getAutomationBudgetUsage, lastAutomationRunsAllFailed,
  getUser, getLeaderboard, getLeaderboardCount, getUserRank, getAllUsers,
  getUsersPaginated, getUsersCount,
  addPoints, setPoints, resetUser,
  recordMessage, recordVoiceMinute,
  logHistory, getHistory,
  logPromotion, getPromotionLog,
  createPromotionRequest, setPromotionRequestMessage,
  getPromotionRequest, getPendingRequest, hasApprovedRequest,
  approvePromotionRequest, claimPromotionRequest, getUserPromotionRequests,
  addScheduledBonus,
  getPendingScheduledBonuses, claimScheduledBonus, // تم التصدير بنجاح هنا
  // Apply system
  getPendingApplication, createApplication, setApplicationLogMessage,
  getLatestPendingApplicationByType, resolveApplication, getApplicationById,
  getPendingApplicationsByType,
  getUnpublishedAcceptedApplications, markApplicationsPublished, claimUnpublishedAcceptedApplications, releaseApplicationsClaim,
  getLastRejectedApplication,
  getApplySettings, setApplyOpen, setApplyPanelRef,
  isBlacklisted, addToBlacklist, removeFromBlacklist, getBlacklist,
  // Staff absence
  setAbsence, endAbsence, getActiveAbsence, getAllActiveAbsences,
  // Member DM preferences
  getDmPreference, setDmPreference, getUserBotLanguage, setUserBotLanguage,
  // Seasons
  getActiveSeason, startSeason, endSeasonAndArchive, listSeasons,
  getSeasonByName, getSeasonById, getSeasonArchive, getSeasonArchiveCount,
  // Anti-Nuke
  logAntiNukeIncident,
  // Dashboard: command management
  getCommandSettings, getAllCommandSettings, setCommandEnabled, resetCommandSettings, bulkUpdateCommandSettings, setCommandRestrictions, setCommandCooldown,
  // Dashboard: dynamic form builder
  getApplyQuestions, getAllApplyQuestionsRaw, replaceApplyQuestions,
  getAutomationRules, getActiveAutomationRules, getAutomationRule, countAutomationRules, createAutomationRule, updateAutomationRule, setAutomationRuleActive, claimAutomationCooldown, AUTOMATION_DELAYED_MAX_PENDING, enqueueAutomationDelayed, claimDueAutomationDelayed, finishAutomationDelayed, releaseAutomationDelayed, recoverStaleAutomationDelayed, getAutomationDelayedSummary, recordAutomationRun, getAutomationRuns,
  getMemberFlowByDay, getModCasesByDay, getModCaseCountsByModerator, getDailyActivityBetween,
  getGuildApplyTypeRows, getGuildApplyTypeRow, countGuildApplyTypes, createGuildApplyType, updateGuildApplyType, setGuildApplyTypeActive,
  // Dashboard: notifications
  addNotification, normalizeNotificationLevel, getNotifications, getUnreadNotificationCount, getNotificationPrefs, setNotificationPrefs, NOTIFICATION_MIN_LEVELS, NOTIFICATION_DM_DIGESTS, getNotificationDigestDue, claimNotificationDigest, markNotificationsRead, archiveOldNotifications, NOTIFICATION_RETENTION_DAYS,
  // Dashboard: activity feed
  addActivityFeedEntry, getRecentActivity,
  getGuildPromotionLog, getGuildPointHistory, getRecentAntiNukeIncidents,
  // Dashboard: welcome/leave settings
  getGuildSettings, setGuildSettings,
  // Achievements
  hasAchievement, awardAchievement, getUserAchievements, getGuildAchievementCounts,
  // Reaction Roles
  addReactionRole, removeReactionRole, getReactionRole, getReactionRolesForMessage, getAllReactionRoles,
  // Suggestions
  createSuggestion, setSuggestionMessage, setSuggestionThread, getSuggestion, voteSuggestion, getSuggestionVoteCounts,
  resolveSuggestion, setSuggestionStatus, deleteSuggestion, getRecentSuggestions, getSuggestionsByStatus, getLastSuggestionTime,
  // Command Aliases (بدون بادئة)
  addCommandAlias, removeCommandAlias, getCommandAliases, getCommandAliasMap,
  // Ticket Staff Members
  addTicketStaffMember, removeTicketStaffMember, getTicketStaffMembers, isTicketStaffMember,
  claimWeeklyDigest, releaseWeeklyDigest, getWeeklyDigestStats,
  createTicketActionRequest, getPendingTicketActionRequests, claimTicketActionRequest, finishTicketActionRequest, failStaleTicketActionRequests, getLatestTicketActionRequests,
  // Tickets
  TICKET_PRIORITIES, getTicketByChannel, setTicketPriority, markTicketFirstResponse, claimTicketPointsAward, reopenTicketClaim, revertReopenClaim, getTicketMetrics,
  touchTicketActivity, getTicketsBreachingSla, claimSlaBreachAlert, releaseSlaBreachAlert, getTicketsInactiveSince, claimInactivityWarning, releaseInactivityWarning, getTicketsDueForAutoClose,
  getOpenTicketForUser, countOpenTicketsForUser, createTicket, getTicketById, reserveTicketSlot, attachTicketChannel, releaseTicketReservation, claimTicket, closeTicket,
  getTicketStats, getRecentTickets, getTicketsForExport,
  createBotProfileRequest, getBotProfileRequest, resolveBotProfileRequest,
  getOwnerActiveGuild, setOwnerActiveGuild,
  getBotProfileRequestHistory, claimBotProfileRequest, rejectBotProfileRequest,
  reclaimFailedBotProfileRequest, finalizeBotProfileRequest,
  getGuildBotProfile, setGuildBotProfile,
  recordJobSuccess, recordJobFailure, markJobAlertSent, getAllJobHealth,
  queueDashboardNotification, drainDashboardNotifications,
  getInboxItems, markInboxItemRead, markAllInboxRead, getPendingActionItems, getInboxUnreadCount,
  purgeOldRecords, getGuildsWithRetentionEnabled,
  createDataDeletionRequest, getPendingDeletionRequests, executeDataDeletion,
  // Starboard
  getStarboardPost, upsertStarboardPost,
  // Giveaways
  createGiveaway, setGiveawayMessage, getGiveaway, getDueGiveaways, markGiveawayEnded,
  enterGiveaway, getGiveawayEntryCount, getGiveawayEntrants, getActiveGiveaways, getRecentGiveaways,
  // Starboard
  getTopStarboardPosts,
  // Auto-Responders
  addAutoResponse, removeAutoResponse, getAutoResponses,
  // Polls
  createPoll, setPollMessage, getPoll, votePoll, getPollResults, getDuePolls, closePoll, getRecentPolls,
  // Birthdays
  setBirthday, removeBirthday, getBirthday, getTodaysUnannouncedBirthdays,
  markBirthdayAnnounced, getUpcomingBirthdays,
  // Temporary Roles
  createTempBan, endActiveTempBans, getDueTempBans, finishTempBan, recordTempBanFailure, getTempBanById, getTempBansForGuild,
  createModActionRequest, getPendingModActionRequests, claimModActionRequest, finishModActionRequest, failStaleModActionRequests, getModActionRequests,
  addTempRole, getDueTempRoles, markTempRoleExpired, revokeTempRole, getActiveTempRoles,
  // Level-Up Role Rewards
  addLevelRole, removeLevelRole, getLevelRoles, getEarnedLevelRoles,
  // Moderation: Warnings
  addWarning, getWarnings, getActiveWarningCount, removeWarning, clearWarnings, getRecentWarnings,
  // Moderation: Actions log
  logModAction, getRecentModActions, getModActionsForUser,
  // Invite Tracker
  upsertInvite, deleteInvite, getGuildInvites, recordInviteJoin, getInviteLeaderboard, getInviteCountForUser,
  // Ticket Transcripts
  saveTicketTranscript, getTicketTranscript,
  // Webhook Relay
  addWebhookRelay, removeWebhookRelay, toggleWebhookRelay, getWebhookRelays, getActiveWebhookRelaysForEvent, recordWebhookRelayAttempt,
  // Moderation Settings
  getModSettings, setModSettings,
  ALL_AUDIT_EVENTS, logServerEvent, getServerAuditLog, getAuditLogSettings, setAuditLogSettings,
  // Config Overrides (dashboard control بدل تعديل config.js)
  getConfigOverride, setConfigOverride, clearConfigOverride, getAllConfigOverrides,
  getPromotionTiers, setPromotionTiers,
  // Panel Builder
  createPanel, getPanel, getGuildPanels, updatePanel, deletePanel,
  addPanelButton, removePanelButton, getPanelButtons, getPanelButton,
  // Custom AutoMod
  addCustomAutomodRule, updateCustomAutomodRule, removeCustomAutomodRule, getCustomAutomodRules, recordCustomAutomodHit, countCustomAutomodRules,
  // AFK
  setAfk, getAfk, clearAfk,
  // Reminders
  addReminder, getDueReminders, markReminderFired, getUserReminders, cancelReminder,
  // Anti-Raid
  getAntiRaidSettings, setAntiRaidSettings, logRaidIncident, getRecentRaidIncidents,
  // Verification
  getVerificationSettings, setVerificationSettings,
  // Confession Box
  getConfessionSettings, setConfessionSettings, addConfession, setConfessionMessage, getLastConfessionTime, getRecentConfessions,
  // Scheduled Announcements
  addScheduledAnnouncement, getDueAnnouncements, markAnnouncementSent, rescheduleAnnouncement, getGuildAnnouncements, deleteScheduledAnnouncement,
  // Slowmode Automation
  getSlowmodeAutomation, setSlowmodeAutomation,
  // Mod Cases (unified numbering)
  createModCase, getModCase, updateModCaseReason, getRecentModCases, getUserModCases,
  // Server Structure Backup
  saveServerBackup, getServerBackup, getGuildBackups, deleteServerBackup,
  // Public API Keys
  addApiKey, getApiKeyByHash, touchApiKeyUsage, getGuildApiKeys, revokeApiKey,
  // Stream Watchers
  addStreamWatcher, getGuildStreamWatchers, getAllStreamWatchers, setStreamWatcherLiveState, removeStreamWatcher, recordStreamWatcherCheck,
  // RSS Feeds
  addRssFeed, getGuildRssFeeds, getAllEnabledRssFeeds, setRssFeedLastItem, toggleRssFeed, removeRssFeed, recordRssFeedCheck,
  getGuildIntegrationsHealth, getFleetIntegrationsHealthSummary,
  // Staff Notes
  addStaffNote, getStaffNotes, removeStaffNote,
  // Watchlist
  addToWatchlist, removeFromWatchlist, isOnWatchlist, getWatchlist,
  // Redeem Codes
  createRedeemCode, getRedeemCode, redeemCode, getGuildRedeemCodes, deleteRedeemCode,
  // Canned Responses
  addCannedResponse, getCannedResponse, getGuildCannedResponses, removeCannedResponse,
  // Sticky Messages
  setStickyMessage, getStickyMessage, updateStickyLastMessage, getGuildStickyMessages, removeStickyMessage,
  // Ticket Departments
  addTicketDepartment, getGuildTicketDepartments, getTicketDepartment, removeTicketDepartment, setTicketDepartment,
  // Ticket Surveys
  addTicketSurvey, getGuildTicketSurveys, getAverageTicketRating, getTicketRatingDistribution,
  drawGiveaway, getGiveawayDraws,
  claimDaily, getDailyStreak,
  createQuest, getQuests, countQuests, setQuestActive, removeQuest, recordQuestProgress, getQuestProgressToday,
  // Ban Appeals
  submitBanAppeal, getPendingBanAppeal, getGuildBanAppeals, resolveBanAppeal, revertBanAppealClaim, getBanAppealById,
  // Bot Status Rotation
  addStatusRotation, getStatusRotation, removeStatusRotation,
  // Maintenance Mode
  getMaintenanceMode, setMaintenanceMode,
  getDashboardNotice, setDashboardNotice,
  isFeatureEnabled, setFeatureFlag, getAllFeatureFlagStates,
  getShopProducts, getShopProduct, createShopProduct, updateShopProduct, deleteShopProduct, decrementShopProductStock, getShopProductAvailability, createShopOrderIfAvailable, SHOP_HOLD_HOURS, checkShopCoupon, discountedShopPrice, getShopCoupons, createShopCoupon, setShopCouponActive, releaseShopCouponForOrder, refundShopOrder, restoreShopProductStock, SHOP_COUPON_CODE_RE, SHOP_COUPON_MAX_PERCENT,
  createShopOrder, getShopOrderForProbotByChannel, recordShopProbotPayment, getShopProbotPaidNet, getShopProbotPayments,
  createStatChannel, getStatChannels, getAllStatChannels, deleteStatChannel, updateStatChannelLastValue, getStatChannelCount, STAT_CHANNEL_TYPES,
  getShopOrder, getShopOrderByTicket, confirmShopOrder, cancelShopOrder, getShopOrders, getShopStats,
  getShopOrderByPaypalOrderId, setShopOrderPaypalId,
  getPaymentGateway, setPaymentGateway,
  bumpDailyActivity, getDailyActivity,
  recordCommandUsage, getCommandUsageStats, getRecentCommandErrors,
  getCustomCommands, getCustomCommand, getCustomCommandByTrigger,
  createCustomCommand, updateCustomCommand, deleteCustomCommand, incrementCustomCommandUses,
  getTicketVolumeByDepartment, getModActionsByType, getPointsDistribution,
  // Join to Create
  getJoinToCreateSettings, setJoinToCreateSettings, addTempVoiceChannel, isTempVoiceChannel, removeTempVoiceChannel,
};
