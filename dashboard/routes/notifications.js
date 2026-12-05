'use strict';
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { csrfProtection } = require('../middleware/csrf');
const db = require('../../utils/database');

const PAGE_SIZE = 25;
const LEVELS = ['info', 'success', 'warning', 'error'];
const MUTE_CHOICES = [0, 60, 480, 1440, 10080];

router.get('/notifications', requireAuth, (req, res) => {
  const userId = req.session.user.id;
  const prefs = db.getNotificationPrefs(userId, req.guildId);
  const level = LEVELS.includes(req.query.level) ? req.query.level : '';
  const unreadOnly = req.query.unread === '1';
  const beforeRaw = parseInt(req.query.before, 10);
  const beforeId = Number.isInteger(beforeRaw) && beforeRaw > 0 ? beforeRaw : undefined;
  // نطلب عنصراً زائداً لمعرفة وجود صفحة تالية
  const rows = db.getNotifications(userId, req.guildId, PAGE_SIZE + 1, { level: level || undefined, unreadOnly, beforeId, minLevel: prefs.min_level });
  const hasMore = rows.length > PAGE_SIZE;
  const items = rows.slice(0, PAGE_SIZE);
  res.render('notifications', {
    title: '🔔 Notifications',
    items, prefs, level, unreadOnly, levels: LEVELS, muteChoices: MUTE_CHOICES,
    nextBefore: hasMore ? items[items.length - 1].id : null,
    unread: db.getUnreadNotificationCount(userId, req.guildId, { minLevel: prefs.min_level }),
  });
});

router.post('/notifications/prefs', requireAuth, csrfProtection, (req, res) => {
  const minLevel = db.NOTIFICATION_MIN_LEVELS.includes(req.body.min_level) ? req.body.min_level : null;
  const mute = req.body.mute_minutes === undefined || req.body.mute_minutes === '' ? 0 : Number(req.body.mute_minutes);
  if (!minLevel || !MUTE_CHOICES.includes(mute)) {
    req.session.flash = { type: 'error', message: res.locals.t('notif.prefs.invalid') };
    return res.redirect('/notifications');
  }
  // ملخص DM: غائب = لا تغيير (نماذج قديمة)، وإلا off|daily فقط
  const dmDigest = req.body.dm_digest === undefined ? undefined : req.body.dm_digest;
  if (dmDigest !== undefined && !db.NOTIFICATION_DM_DIGESTS.includes(dmDigest)) {
    req.session.flash = { type: 'error', message: res.locals.t('notif.prefs.invalid') };
    return res.redirect('/notifications');
  }
  db.setNotificationPrefs(req.session.user.id, req.guildId, { minLevel, muteMinutes: mute, dmDigest });
  req.session.flash = { type: 'success', message: res.locals.t('notif.prefs.saved') };
  res.redirect('/notifications');
});

router.post('/notifications/read-all', requireAuth, csrfProtection, (req, res) => {
  db.markNotificationsRead(req.session.user.id, req.guildId);
  res.redirect('/notifications');
});

module.exports = router;
