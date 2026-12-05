# LyrixBot

A Discord bot with a web dashboard, built for Arabic-speaking communities. Moderation, tickets, staff points and promotions, staff applications, and Quran / prayer-time features in one project.

The bot's replies are in Arabic by default (English, French, German, Spanish, Portuguese, Russian and Turkish are also available). The dashboard ships in 15 languages.

## Features

**Moderation**
- ban, kick, timeout, warn, purge, unban, with case tracking and warning escalation
- Anti-nuke, anti-raid, automod (built-in and custom rules), scam link detection
- Audit log, staff notes, watchlist, ban appeals

**Community**
- Ticket system with departments, transcripts, SLA alerts and ratings
- Giveaways, polls, suggestions, confessions, reaction roles, temp roles
- Welcome / leave messages, birthdays, invite tracker, stat channels
- Levels, rank cards, daily rewards and streaks, quests, achievements
- Shop with coupons and redeem codes (ProBot and PayPal payments supported)

**Staff management**
- Points by messages and voice time, leaderboards, seasons
- Promotion tiers and promotion requests
- Staff application system with review channel and blacklist
- Absence tracking

**Islamic features**
- Quran recitation in voice channels, radio, prayer times, azkar, tafsir

**Dashboard**
- Discord OAuth2 login, per-server settings, role-based access
- Analytics, audit log export, backups, automations, appearance studio
- Public pages with SEO metadata

## Requirements

- Node.js 20 or newer
- A Discord application with a bot token ([Developer Portal](https://discord.com/developers/applications))
- The Server Members and Message Content privileged intents enabled for the bot

## Setup

```bash
git clone https://github.com/<your-user>/LyrixBot.git
cd LyrixBot
npm install
cp .env.example .env
```

Fill in `.env`, then register the slash commands and start everything:

```bash
npm run deploy
npm start
```

`npm start` runs the bot (`index.js`) and the dashboard (`dashboard/server.js`) together. You can also run them separately:

```bash
node index.js
npm run dashboard
```

The SQLite database (`data.db`) is created on first run.

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `TOKEN` | yes | Bot token |
| `CLIENT_ID` | yes | Application ID |
| `DISCORD_CLIENT_SECRET` | dashboard | OAuth2 client secret |
| `SESSION_SECRET` | dashboard | Long random string. Required when `NODE_ENV=production` |
| `BASE_URL` | dashboard | Public URL of the dashboard, no trailing slash |
| `PORT` | no | Dashboard port, defaults to 3000 |
| `OWNER_IDS` | no | Comma-separated user IDs with owner access |
| `PROTECTED_ACCOUNT_IDS` | no | Extra accounts protected by anti-nuke (owners are always protected) |
| `GUILD_ID` | no | Your own server ID |
| `BOT_NAME`, `FOOTER_TEXT`, `FOOTER_ICON`, `SUPPORT_URL` | no | Branding |
| `MONITOR_CHANNEL_ID` | no | Channel where the bot keeps a live status message |
| `DATABASE_PATH` | no | Custom path for the SQLite file |

For OAuth2 to work, add `<BASE_URL>/auth/discord/callback` to the redirect list of your application.

### Server-specific settings

Role and channel IDs are not hardcoded. Most of them are configured per server from the dashboard.

Defaults live in `utils/config.js`. To override them for your own deployment without editing tracked files, create `utils/config.local.js` (gitignored); its exports are merged over the defaults:

```js
module.exports = {
  ALLOWED_ADMIN_ROLE_IDS: ['123456789012345678'],
  APPLICATION_REVIEWER_ROLE_ID: '123456789012345678',
};
```

### Using your own domain and branding

Nothing in the project is tied to a specific bot, domain or server. Everything the public pages show comes from your `.env`:

| What | Where it comes from |
|---|---|
| Site URL in links, canonical tags, JSON-LD | `BASE_URL` |
| "Add to Discord" button | `CLIENT_ID` |
| Support / community link (hidden when empty) | `SUPPORT_URL` |
| Bot name and footer | `BOT_NAME`, `FOOTER_TEXT`, `FOOTER_ICON` |
| `robots.txt` and `sitemap.xml` | generated from `BASE_URL` |

Steps for a fresh install:

1. Create your own application at the Discord Developer Portal and copy the token, application ID and client secret into `.env`.
2. Set `BASE_URL` to the address your dashboard will be served from, and add `<BASE_URL>/auth/discord/callback` to the application's OAuth2 redirects.
3. Set `OWNER_IDS` to your Discord user ID.
4. Run `npm run deploy`, then `npm start`.
5. Open the dashboard, log in, pick your server and configure roles and channels there.

If you use Google Search Console, verify your site with a DNS record or by adding your own verification file to `dashboard/public/`.

### Production

```bash
npm install -g pm2
pm2 start ecosystem.config.js
```

The dashboard expects to sit behind a reverse proxy (`trust proxy` is enabled). The footer ambient audio widget is optional: create `dashboard/public/audio/` and put an `ambient.mp3` in it to enable it.

## Tests

```bash
npm test
```

Tests use a temporary database and never touch `data.db`.

## Project layout

```
index.js              bot entry point
commands/             slash commands
events/               Discord event handlers
utils/                bot logic, database, i18n
dashboard/            Express app (routes, views, services, locales)
scripts/              maintenance scripts
tests/                Jest tests
```

## License

[MIT](./LICENSE)
