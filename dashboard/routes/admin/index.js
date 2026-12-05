'use strict';
const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');

const { requireAuth, attachTier, requireAdmin, requireSuperAdmin } = require('../../middleware/auth');
const { csrfProtection } = require('../../middleware/csrf');
const { setFlash } = require('../../middleware/flash');
const { adminActionLimiter } = require('../../middleware/rateLimit');
const db = require('../../../utils/database');
const { Types } = require('../../../utils/applyConfig');
const applyService = require('../../services/applyService');
const discordApi = require('../../services/discordApi');
const { broadcast } = require('../../services/sse');
const { resolveWelcomeLeaveSettings } = require('../../../utils/welcomeMessages');
const { refreshAutoResponseCache } = require('../../../utils/autoResponder');
const env = require('../../config/env');

router.use('/admin', requireAuth, attachTier, requireAdmin);

router.use('/admin/system-config', requireSuperAdmin);
router.use('/admin/panels', requireSuperAdmin);
router.use('/admin/automod-custom', requireSuperAdmin);
router.use('/admin/application-types', requireSuperAdmin);
router.use('/admin/automations', requireSuperAdmin);
router.use('/admin/webhooks', requireSuperAdmin);
router.use('/admin/bot-profile', requireSuperAdmin);
router.use('/admin/job-health', requireSuperAdmin);
router.use('/admin/data-retention', requireSuperAdmin);
router.use('/admin/clone-settings', requireSuperAdmin);
router.use('/admin/antiraid', requireSuperAdmin);
router.use('/admin/confessions', requireSuperAdmin);
router.use('/admin/backup', requireSuperAdmin);
router.use('/admin/server-backup', requireSuperAdmin);
router.use('/admin/api-keys', requireSuperAdmin);
router.use('/admin/rss-feeds', requireSuperAdmin);
router.use('/admin/stream-watchers', requireSuperAdmin);
router.use('/admin/integrations-health', requireSuperAdmin);
router.use('/admin/maintenance', requireSuperAdmin);
router.use('/admin/status-rotation', requireSuperAdmin);
router.use('/admin/redeem-codes', requireSuperAdmin);
router.use('/admin/payment-gateways', requireSuperAdmin);
router.use('/admin/emojis', requireSuperAdmin);
router.use('/admin/templates', requireSuperAdmin);
router.use('/admin', express.urlencoded({ extended: true, limit: '5mb' })); // 5mb لدعم لصق نسخ احتياطية كبيرة بصفحة /admin/backup
router.use('/admin', express.json({ limit: '5mb' }));
router.use('/admin', csrfProtection);
router.use('/admin', adminActionLimiter);

router.use('/admin', (req, res, next) => {
  if (req.method === 'POST' && req.session?.user) {
    const { logServerEvent } = require('../../../utils/database');
    logServerEvent(
      req.guildId,
      'dashboard_action',
      req.session.user.id,
      null,
      { path: req.path, username: req.session.user.username },
    );
  }
  next();
});

const ctx = {
  db, discordApi, broadcast, setFlash, Types, applyService,
  resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path,
  csrfProtection, adminActionLimiter,
};

require('./overview')(router, ctx);
require('./engagement')(router, ctx);
require('./quests')(router, ctx);
require('./server-events')(router, ctx);
require('./audit-log')(router, ctx);
require('./applications')(router, ctx);
require('./points-forms')(router, ctx);
require('./automod')(router, ctx);
require('./moderation')(router, ctx);
require('./mod-actions')(router, ctx);
require('./invites-webhooks')(router, ctx);
require('./system-config')(router, ctx);
require('./panels')(router, ctx);
require('./stat-channels')(router, ctx);
require('./application-types')(router, ctx);
require('./automations')(router, ctx);
require('./style-guide')(router, ctx);
require('./promotion-tiers')(router, ctx);
require('./shop')(router, ctx);
require('./payment-gateways')(router, ctx);
require('./automod-custom')(router, ctx);
require('./community-safety')(router, ctx);
require('./cases-analytics')(router, ctx);
require('./command-usage')(router, ctx);
require('./custom-commands')(router, ctx);
require('./inbox')(router, ctx);
require('./backup')(router, ctx);
require('./templates')(router, ctx);
require('./server-backup-search')(router, ctx);
require('./integrations')(router, ctx);
require('./integration-health')(router, ctx);
require('./appeals-watchlist')(router, ctx);
require('./quick-tools')(router, ctx);
require('./voice-notes-emojis')(router, ctx);
require('./bot-profile')(router, ctx);
require('./ops')(router, ctx);
require('./clone-settings')(router, ctx);

module.exports = router;
