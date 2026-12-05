'use strict';
const express = require('express');
const rateLimit = require('express-rate-limit');
const { csrfProtection } = require('../middleware/csrf');
const Core = require('../public/js/appearance-core.js');
const db = require('../../utils/database');

const router = express.Router();
const limiter = rateLimit({ windowMs: 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited' } });

function requireUser(req, res, next) {
  if (!req.session?.user) return res.status(401).json({ error: 'unauthenticated' });
  next();
}

router.get('/appearance', requireUser, limiter, (req, res) => {
  const row = db.getUserAppearance(req.session.user.id);
  res.set('Cache-Control', 'no-store');
  res.json(row ? { prefs: row.prefs, theme: row.theme, updatedAt: row.updatedAt } : { prefs: null });
});

router.put('/appearance', requireUser, limiter, express.json({ limit: '4kb' }), csrfProtection, (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
  if (!body) return res.status(400).json({ error: 'invalid' });
  const theme = body.theme === 'system' || Core.THEMES.includes(body.theme) ? body.theme : null;
  const ts = Number(body.updatedAt);
  const now = Date.now();
  if (!theme || !Number.isFinite(ts) || ts <= 0 || ts > now + 5 * 60 * 1000) return res.status(400).json({ error: 'invalid' });
  const prefs = Core.sanitize(body.prefs);
  if (prefs.music.mood === 'custom') prefs.music.mood = 'calm';
  prefs.music.on = prefs.music.on === true;
  const written = db.setUserAppearance(req.session.user.id, prefs, theme, ts);
  res.json({ ok: true, written });
});

router.delete('/appearance', requireUser, limiter, csrfProtection, (req, res) => {
  db.deleteUserAppearance(req.session.user.id);
  res.json({ ok: true });
});

module.exports = router;
