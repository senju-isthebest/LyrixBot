const express = require('express');
const router = express.Router();

const { requireAuth, requireStaff } = require('../middleware/auth');
const { csrfProtection } = require('../middleware/csrf');
const { registerClient } = require('../services/sse');
const { getLiveStatus } = require('../services/telemetry');
const db = require('../../utils/database');
const env = require('../config/env');

router.get('/stream', requireAuth, requireStaff, (req, res) => {
  const unregister = registerClient(res, req.guildId);
  req.on('close', unregister);
});

router.get('/telemetry', (req, res) => {
  res.json(getLiveStatus());
});

router.get('/notifications', requireAuth, (req, res) => {
  const prefs = db.getNotificationPrefs(req.session.user.id, req.guildId);
  const notifications = db.getNotifications(req.session.user.id, req.guildId, 20, { minLevel: prefs.min_level });
  const unread = db.getUnreadNotificationCount(req.session.user.id, req.guildId, { minLevel: prefs.min_level });
  res.json({ notifications, unread, prefs: { minLevel: prefs.min_level, muted: prefs.muted } });
});

router.post('/notifications/read', requireAuth, csrfProtection, (req, res) => {
  db.markNotificationsRead(req.session.user.id, req.guildId);
  res.json({ ok: true });
});

router.get('/activity', (req, res) => {
  if (!req.session?.user) return res.status(401).json([]);
  res.json(db.getRecentActivity(req.guildId, 15));
});

module.exports = router;
