'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  router.get('/admin/server-backup', (req, res) => {
    const backups = db.getGuildBackups(req.guildId);
    res.render('admin/server-backup', { title: '🏗️ نسخ احتياطي لبنية السيرفر', backups });
  });

  router.post('/admin/server-backup/:id/delete', (req, res) => {
    const removed = db.deleteServerBackup(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, removed ? 'success' : 'error', removed ? 'تم حذف النسخة الاحتياطية.' : 'ما لقيت هذي النسخة.');
    res.redirect('/admin/server-backup');
  });

  router.get('/admin/search', (req, res) => {
    const q = (req.query.q || '').trim();
    const guildId = req.guildId;
    const results = { byUserId: null, warnings: [], suggestions: [], tickets: [], modCases: [], confessions: [] };

    if (q.length >= 2) {
      const isId = /^\d{15,25}$/.test(q);
      const like = `%${q}%`;

      if (isId) {
        results.byUserId = {
          userId: q,
          user: db.getUser(q, guildId),
          warningCount: db.getActiveWarningCount(guildId, q, require('../../../utils/moderation').warnExpiryDays(guildId)),
          modCases: db.getUserModCases(guildId, q, 10),
          inviteCount: db.getInviteCountForUser(guildId, q),
        };
      }

      results.warnings = db.db.prepare(
        `SELECT * FROM warnings WHERE guild_id = ? AND (user_id = ? OR reason LIKE ?) ORDER BY id DESC LIMIT 15`,
      ).all(guildId, q, like);

      results.suggestions = db.db.prepare(
        `SELECT * FROM suggestions WHERE guild_id = ? AND (user_id = ? OR content LIKE ?) ORDER BY id DESC LIMIT 15`,
      ).all(guildId, q, like);

      results.tickets = db.db.prepare(
        `SELECT * FROM tickets WHERE guild_id = ? AND (user_id = ? OR subject LIKE ?) ORDER BY id DESC LIMIT 15`,
      ).all(guildId, q, like);

      results.modCases = db.db.prepare(
        `SELECT * FROM mod_cases WHERE guild_id = ? AND (user_id = ? OR moderator_id = ? OR reason LIKE ?) ORDER BY case_number DESC LIMIT 15`,
      ).all(guildId, q, q, like);

      results.confessions = db.db.prepare(
        `SELECT * FROM confessions WHERE guild_id = ? AND (user_id = ? OR content LIKE ?) ORDER BY id DESC LIMIT 15`,
      ).all(guildId, q, like);
    }

    res.render('admin/search', { title: '🔍 بحث شامل', query: q, results });
  });

};
