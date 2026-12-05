const { Client, GatewayIntentBits, Collection, Partials, ActivityType } = require('discord.js');
const fs   = require('fs');
const path = require('path');
require('dotenv').config();

process.env.FFMPEG_PATH = require('ffmpeg-static');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.DirectMessageReactions,
    GatewayIntentBits.GuildIntegrations,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildInvites,
  ],
  partials: [
    Partials.Channel,
    Partials.Message,
    Partials.User,
    Partials.Reaction,
  ],
});

client.commands  = new Collection();
client.cooldowns = new Collection();

client.Radio      = new Collection();
/** @type {Collection<string, NodeJS.Timeout>} */
client.Azkar      = new Collection();
/** @type {Collection<string, object>} */
client.PrayerJobs = new Collection();

const { db, getPendingScheduledBonuses, claimScheduledBonus } = require('./utils/database');
const { activateBonus } = require('./utils/bonusManager');

db.exec(`
  CREATE TABLE IF NOT EXISTS islamic_settings (
    key   TEXT PRIMARY KEY,
    value TEXT
  );
`);

// Simple get/set helpers on the same DB
client.islamicDB = {
  get: (key) => {
    const row = db.prepare('SELECT value FROM islamic_settings WHERE key = ?').get(key);
    return row ? JSON.parse(row.value) : null;
  },
  set: (key, value) => {
    db.prepare('INSERT OR REPLACE INTO islamic_settings (key, value) VALUES (?, ?)').run(key, JSON.stringify(value));
  },
  delete: (key) => {
    db.prepare('DELETE FROM islamic_settings WHERE key = ?').run(key);
  },
  /** Returns all values whose key ends with `suffix` */
  endsWith: (suffix) => {
    const rows = db.prepare("SELECT key, value FROM islamic_settings WHERE key LIKE ?").all('%' + suffix);
    const result = {};
    for (const row of rows) result[row.key] = JSON.parse(row.value);
    return result;
  },
};

function loadCommandsFrom(dir) {
  if (!fs.existsSync(dir)) return;
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) {
    const cmd = require(path.join(dir, file));
    if (!cmd.data || !cmd.execute) {
      console.warn(`⚠️ ${file} ناقص`);
      continue;
    }
    client.commands.set(cmd.data.name, cmd);
    console.log(`📦 أمر: /${cmd.data.name}`);
  }
  // Recurse into subdirs
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) loadCommandsFrom(path.join(dir, entry.name));
  }
}

loadCommandsFrom(path.join(__dirname, 'commands'));

const eventsPath = path.join(__dirname, 'events');
for (const file of fs.readdirSync(eventsPath).filter(f => f.endsWith('.js'))) {
  const event = require(path.join(eventsPath, file));
  if (!event.name) { console.log(`⏭️ تخطي utility: ${file}`); continue; }
  if (event.once) {
    client.once(event.name, (...args) => event.execute(...args, client));
  } else {
    client.on(event.name, (...args) => event.execute(...args, client));
  }
  console.log(`⚡ حدث: ${event.name}`);
}

client.once('ready', () => {
  client.user.setPresence({
    status: 'dnd',
    activities: process.env.SUPPORT_URL
      ? [{ name: process.env.SUPPORT_URL.replace(/^https?:\/\//, ''), type: ActivityType.Competing }]
      : [{ name: '/help', type: ActivityType.Playing }],
  });
  console.log(`🎮 الحالة: ${client.user.presence?.activities[0]?.name ?? 'مضبوطة'}`);

  console.log(`🤖 المجدول يعمل الآن بشكل مستقل لتفقد الفعاليات...`);

  try {
    const { restoreActiveBonus } = require('./utils/bonusManager');
    restoreActiveBonus();
  } catch (err) {
    console.error('[BonusPoints Startup] Failed to run restoreActiveBonus:', err);
  }

  setInterval(() => {
    try {
      const now = Math.floor(Date.now() / 1000);
      
      // جلب الفعاليات المجدولة من الداتابيز التي حان وقت بدئها
      if (typeof getPendingScheduledBonuses === 'function') {
        const pendingBonuses = getPendingScheduledBonuses(now);

        for (const bonus of pendingBonuses) {
          if (!claimScheduledBonus(bonus.id)) continue;

          activateBonus({
            guildId: bonus.guild_id,
            multiplier: bonus.multiplier,
            endTimestamp: bonus.end_timestamp,
            activatedById: bonus.activated_by_id,
          });

          console.log(`[Scheduler] Activated scheduled bonus x${bonus.multiplier} for Guild: ${bonus.guild_id}`);
        }
      }
    } catch (error) {
      console.error('[Scheduler Error] Failed checking scheduled bonuses:', error);
    }
  }, 60000); // تفحص الداتابيز تلقائياً كل دقيقة واحدة
});

require('./utils/gracefulShutdown').installGracefulShutdown({ client, closeDb: () => db.close() });

client.login(process.env.TOKEN);