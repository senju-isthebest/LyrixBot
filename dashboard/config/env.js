require('dotenv').config();

const IS_PROD = process.env.NODE_ENV === 'production';

if (IS_PROD && !process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET must be set when NODE_ENV=production');
}

const PORT = parseInt(process.env.PORT, 10) || 3000;

const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');

module.exports = {
  PORT,
  BASE_URL,
  NODE_ENV: process.env.NODE_ENV || 'development',
  IS_PROD,

  DISCORD_CLIENT_ID: process.env.CLIENT_ID,
  DISCORD_CLIENT_SECRET: process.env.DISCORD_CLIENT_SECRET,
  DISCORD_BOT_TOKEN: process.env.TOKEN,
  DISCORD_GUILD_ID: process.env.GUILD_ID,
  OAUTH_REDIRECT_URI: `${BASE_URL}/auth/discord/callback`,

  SESSION_SECRET: process.env.SESSION_SECRET || 'dev-only-session-secret',

  ADMIN_ROLE_ID: process.env.APPLICATION_REVIEWER_ROLE_ID_OVERRIDE || null, // اختياري، الافتراضي يُقرأ من config.js
};
