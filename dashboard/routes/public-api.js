const express = require('express');
const router = express.Router();
const crypto = require('crypto');

const db = require('../../utils/database');
const env = require('../config/env');
const { getLiveStatus } = require('../services/telemetry');

function hashKey(rawKey) {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

function requireApiKey(req, res, next) {
  const header = req.headers.authorization || '';
  const rawKey = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!rawKey) return res.status(401).json({ error: 'Missing API key. Use: Authorization: Bearer <key>' });

  const keyData = db.getApiKeyByHash(hashKey(rawKey));
  if (!keyData) return res.status(401).json({ error: 'Invalid or revoked API key.' });

  if (!keyData.guild_id) {
    return res.status(403).json({ error: 'This API key is not bound to a server.' });
  }

  db.touchApiKeyUsage(keyData.id);
  req.apiKey = keyData;
  req.guildId = keyData.guild_id;
  next();
}

function requireScope(scope) {
  return (req, res, next) => {
    if (!req.apiKey.scopes.includes(scope)) {
      return res.status(403).json({ error: `This key doesn't have the "${scope}" scope.` });
    }
    next();
  };
}

router.use(requireApiKey);

router.get('/leaderboard', requireScope('read'), (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 50, 100);
  const entries = db.getLeaderboard(req.guildId, limit);
  res.json({ guildId: req.guildId, entries });
});

router.get('/users/:userId', requireScope('read'), (req, res) => {
  const user = db.getUser(req.params.userId, req.guildId);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  res.json(user);
});

router.get('/status', requireScope('read'), (req, res) => {
  res.json(getLiveStatus());
});

router.get('/tickets/stats', requireScope('read'), (req, res) => {
  res.json(db.getTicketStats(req.guildId));
});

router.get('/suggestions', requireScope('read'), (req, res) => {
  const status = req.query.status || null;
  const suggestions = status
    ? db.getSuggestionsByStatus(req.guildId, status, 50)
    : db.getRecentSuggestions(req.guildId, 50);
  res.json({ suggestions });
});

router.post('/points/:userId/add', express.json(), requireScope('write'), (req, res) => {
  const { parsePointsAmount, isValidUserId, MAX_ADJUSTMENT } = require('../../utils/pointsInput');
  if (!isValidUserId(req.params.userId)) return res.status(400).json({ error: 'userId must be a Discord user ID.' });
  const amount = parsePointsAmount(req.body?.amount);
  if (amount === null) return res.status(400).json({ error: `amount must be a non-zero integer with absolute value <= ${MAX_ADJUSTMENT}.` });

  db.addPoints(req.params.userId, req.guildId, amount, `API: ${req.apiKey.label || req.apiKey.id}`);
  const user = db.getUser(req.params.userId, req.guildId);
  res.json({ ok: true, user });
});

module.exports = router;
