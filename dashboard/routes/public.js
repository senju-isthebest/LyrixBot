'use strict';

const express = require('express');
const router = express.Router();

const { broadcast } = require('../services/sse');
const { translate } = require('../middleware/i18n');
const discordApi = require('../services/discordApi');
const { createAppealLimiter } = require('../middleware/rateLimit');

const db = require('../../utils/database');
const env = require('../config/env');
const { getLiveStatus } = require('../services/telemetry');
const { getCommandCatalog } = require('../../utils/commandCatalog');
const { PUBLIC_COMMAND_DESCRIPTIONS } = require('../../utils/publicCommandDescriptions');
const { FEATURE_PAGES } = require('../../utils/featurePages');
const { ARABIC_PAGE } = require('../../utils/arabicPage');

const NOINDEX_PATHS = new Set([
  '/appeal',
  '/leaderboard',
  '/status',
  '/status/data.json'
]);

router.use((req, res, next) => {
  if (NOINDEX_PATHS.has(req.path)) {
    res.set('X-Robots-Tag', 'noindex');
  }
  next();
});

const SITEMAP_PAGES = [
  ['/', 'weekly', '1.0'],
  ['/about', 'monthly', '0.8'],
  ['/commands', 'weekly', '0.8'],
  ['/privacy', 'yearly', '0.4'],
  ['/terms', 'yearly', '0.4'],
  ['/contact', 'monthly', '0.6'],
  ['/ar', 'monthly', '0.7'],
  ['/features/moderation', 'monthly', '0.7'],
  ['/features/tickets', 'monthly', '0.7'],
  ['/features/staff-management', 'monthly', '0.7'],
  ['/features/quran', 'monthly', '0.7'],
  ['/features/protection', 'monthly', '0.7'],
  ['/features/automation', 'monthly', '0.7'],
  ['/features/community', 'monthly', '0.7'],
  ['/features/rewards', 'monthly', '0.7'],
];

router.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(
    `User-agent: *\nAllow: /\nDisallow: /auth/\n\nSitemap: ${env.BASE_URL}/sitemap.xml\n`
  );
});

router.get('/sitemap.xml', (req, res) => {
  const urls = SITEMAP_PAGES.map(([loc, changefreq, priority]) =>
    `  <url>\n    <loc>${env.BASE_URL}${loc}</loc>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`
  ).join('\n');
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
  );
});

function renderPublicPage(req, res, page, title) {
  return res.render(`public/${page}`, {
    title,
    lang: res.locals.lang || 'en',
    dir: res.locals.dir || 'ltr'
  });
}

router.get('/about', (req, res) => {
  renderPublicPage(req, res, 'about', 'About LyrixBot');
});

router.get('/privacy', (req, res) => {
  renderPublicPage(req, res, 'privacy', 'Privacy Policy - LyrixBot');
});

router.get('/terms', (req, res) => {
  renderPublicPage(req, res, 'terms', 'Terms of Service - LyrixBot');
});

router.get('/contact', (req, res) => {
  renderPublicPage(req, res, 'contact', 'Contact & Support - LyrixBot');
});

const PUBLIC_COMMAND_GROUPS = [
  {
    name: 'Moderation',
    commands: [
      'ban', 'kick', 'purge', 'timeout', 'unban', 'untimeout', 'warn', 'warnings',
      'case', 'note', 'watchlist', 'snipe', 'appeal-review', 'temprole'
    ]
  },
  {
    name: 'Tickets & Support',
    commands: [
      'ticket', 'ticketstaff', 'setup-tickets', 'setup-ticket-departments', 'tag',
      'suggest', 'suggestion'
    ]
  },
  {
    name: 'Applications',
    commands: [
      'apply-blacklist', 'apply-publish', 'apply-toggle', 'result', 'setup-apply'
    ]
  },
  {
    name: 'Staff Management',
    commands: ['absence', 'demote', 'request-promotion']
  },
  {
    name: 'Staff Points',
    commands: [
      'addpoints', 'removepoints', 'setpoints', 'resetpoints', 'points', 'points-bonus',
      'points-bonus-status', 'points-bonus-stop', 'leaderboard', 'profile', 'season'
    ]
  },
  {
    name: 'Rewards & Progress',
    commands: [
      'achievements', 'daily', 'quests', 'rank', 'levelroles', 'redeem',
      'redeem-admin', 'shop'
    ]
  },
  {
    name: 'Community Tools',
    commands: [
      'afk', 'autoresponder', 'birthday', 'confess', 'giveaway', 'invites', 'poll',
      'reaction-roles', 'remind'
    ]
  },
  {
    name: 'Server Setup & Utilities',
    commands: ['help', 'server-backup', 'settings', 'setup-verification', 'translate']
  },
  {
    name: 'Islamic & Quran',
    commands: [
      'azkar', 'list-reciters', 'play-quran', 'prayer', 'quran', 'quran-queue',
      'quran-skip', 'quran-stop', 'radio', 'setup-islamic'
    ]
  }
];

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function titleCase(text) {
  return String(text)
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, ch => ch.toUpperCase());
}

function buildCommandGroups(commands) {
  const groupByCommand = new Map();
  PUBLIC_COMMAND_GROUPS.forEach(group => {
    group.commands.forEach(name => groupByCommand.set(name, group.name));
  });

  const buckets = new Map(PUBLIC_COMMAND_GROUPS.map(group => [group.name, []]));

  commands.forEach(command => {
    const groupName =
      groupByCommand.get(command.name) ||
      (command.category === 'general' ? 'More Commands' : titleCase(command.category));

    if (!buckets.has(groupName)) buckets.set(groupName, []);
    buckets.get(groupName).push(command);
  });

  return [...buckets.entries()]
    .filter(([, list]) => list.length > 0)
    .map(([name, list]) => ({ name, slug: slugify(name), commands: list }));
}

function getPublicCommands() {
  return getCommandCatalog().map(command => ({
    ...command,
    description: PUBLIC_COMMAND_DESCRIPTIONS[command.name] || ''
  }));
}

router.get('/commands', (req, res) => {
  const commands = getPublicCommands();
  const groups = buildCommandGroups(commands);

  res.render('public/commands', {
    title: 'LyrixBot Commands | Discord Bot Commands List',
    lang: 'en',
    dir: 'ltr',
    commands,
    groups
  });
});

router.get('/ar', (req, res) => {
  const commands = getCommandCatalog();
  const groups = buildCommandGroups(commands).map(group => ({
    ...group,
    name: ARABIC_PAGE.groupNames[group.name] || group.name
  }));

  res.render('public/ar', {
    title: ARABIC_PAGE.title,
    lang: 'ar',
    dir: 'rtl',
    page: ARABIC_PAGE,
    groups,
    commandCount: commands.length
  });
});

router.get('/features/:slug', (req, res, next) => {
  const page = FEATURE_PAGES.find(item => item.slug === req.params.slug);
  if (!page) return next();

  const groups = buildCommandGroups(getPublicCommands())
    .filter(group => page.groups.includes(group.name));

  res.render('public/feature', {
    title: page.title,
    lang: 'en',
    dir: 'ltr',
    page,
    pages: FEATURE_PAGES,
    groups
  });
});

router.get('/appeal', (req, res) => {
  res.render('public/appeal', {
    title: `📮 ${translate(req.lang, 'public.appeal.title')}`,
    lang: res.locals.lang || 'ar',
    dir: res.locals.dir || 'rtl',
    submitted: false,
    error: null
  });
});

function renderAppealError(req, res, key, status = 200) {
  return res.status(status).render('public/appeal', {
    title: `📮 ${translate(req.lang, 'public.appeal.title')}`,
    lang: res.locals.lang || 'ar',
    dir: res.locals.dir || 'rtl',
    submitted: false,
    error: translate(req.lang, key)
  });
}

const appealLimiter = createAppealLimiter((req, res) =>
  renderAppealError(req, res, 'public.appeal.errorRateLimited', 429)
);

router.post(
  '/appeal',
  appealLimiter,
  require('express').urlencoded({ extended: true }),
  async (req, res) => {
    const userId = (req.body.user_id || '').trim();
    const reason = (req.body.reason || '').trim();

    if (!/^\d{15,25}$/.test(userId) || reason.length < 10 || reason.length > 2000) {
      return res.render('public/appeal', {
        title: `📮 ${translate(req.lang, 'public.appeal.title')}`,
        lang: res.locals.lang || 'ar',
        dir: res.locals.dir || 'rtl',
        submitted: false,
        error: translate(req.lang, 'public.appeal.errorValidation')
      });
    }

    const guildId = req.guildId;
    const existing = db.getPendingBanAppeal(guildId, userId);

    if (existing) {
      return res.render('public/appeal', {
        title: `📮 ${translate(req.lang, 'public.appeal.title')}`,
        lang: res.locals.lang || 'ar',
        dir: res.locals.dir || 'rtl',
        submitted: false,
        error: translate(req.lang, 'public.appeal.errorAlreadyPending')
      });
    }

    try {
      await discordApi.getGuildBan(guildId, userId);
    } catch (err) {
      if (err && err.statusCode === 404) {
        return renderAppealError(req, res, 'public.appeal.errorNotBanned');
      }

      console.warn(`[appeal] تعذر التحقق من الحظر (guild=${guildId}): ${err && err.message}`);
    }

    db.submitBanAppeal(guildId, userId, reason);

    broadcast(
      'notification',
      {
        title: `📮 ${translate(req.lang, 'public.appeal.newAppealNotifTitle')}`,
        body: translate(req.lang, 'public.appeal.newAppealNotifBody')
          .replace('{userId}', userId),
        level: 'info'
      },
      guildId
    );

    res.render('public/appeal', {
      title: `📮 ${translate(req.lang, 'public.appeal.title')}`,
      lang: res.locals.lang || 'ar',
      dir: res.locals.dir || 'rtl',
      submitted: true,
      error: null
    });
  }
);

router.get('/leaderboard', (req, res) => {
  const guildId = req.guildId;
  const top = db.getLeaderboard(guildId, 50);

  res.render('public/leaderboard', {
    title: `🏆 ${translate(req.lang, 'public.leaderboard.title')}`,
    lang: res.locals.lang || 'ar',
    dir: res.locals.dir || 'rtl',
    entries: top
  });
});

router.get('/status', (req, res) => {
  const status = getLiveStatus();
  const ticketStats = db.getTicketStats(req.guildId);

  res.render('public/status', {
    title: `📡 ${translate(req.lang, 'public.status.title')}`,
    lang: res.locals.lang || 'ar',
    dir: res.locals.dir || 'ltr',
    status,
    ticketStats
  });
});

router.get('/status/data.json', (req, res) => {
  const status = getLiveStatus();

  res.json({
    ...status,
    checkedAt: new Date().toISOString()
  });
});

module.exports = router;
