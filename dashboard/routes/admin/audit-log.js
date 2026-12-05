'use strict';

const { toCsv } = require('../../../utils/csv');

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;
  const { getConfig } = require('../../../utils/configResolver');

  router.get('/admin/audit-log', (req, res) => {
    const promotions = db.getGuildPromotionLog(req.guildId, 50);
    const pointHistory = db.getGuildPointHistory(req.guildId, 50);
    const antiNuke = db.getRecentAntiNukeIncidents(req.guildId, 50);

    const serverEventFilter = db.ALL_AUDIT_EVENTS.includes(req.query.event) ? req.query.event : null;
    const serverEvents = db.getServerAuditLog(req.guildId, { eventType: serverEventFilter, limit: 100 });
    const auditSettings = db.getAuditLogSettings(req.guildId);
    const retentionDays = getConfig(req.guildId, 'DATA_RETENTION_DAYS');

    res.render('admin/audit-log', {
      title: res.locals.t('nav.auditLog'),
      promotions, pointHistory, antiNuke,
      serverEvents, auditSettings, serverEventFilter,
      allAuditEvents: db.ALL_AUDIT_EVENTS,
      retentionDays,
    });
  });

  router.post('/admin/audit-log/settings', (req, res) => {
    const channelId = (req.body.audit_log_channel_id || '').trim();
    const enabledEvents = Array.isArray(req.body.events) ? req.body.events : (req.body.events ? [req.body.events] : []);
    const validEvents = enabledEvents.filter(e => db.ALL_AUDIT_EVENTS.includes(e));

    db.setAuditLogSettings(req.guildId, { channelId: channelId || null, enabledEvents: validEvents });
    setFlash(req, 'success', 'تم حفظ إعدادات سجل الأحداث.');
    res.redirect('/admin/audit-log');
  });

  router.get('/admin/audit-log/export.csv', (req, res) => {
    const pointHistory = db.getGuildPointHistory(req.guildId, 1000);
    const csv = toCsv(
      ['user_id', 'delta', 'reason', 'by_user_id', 'created_at'],
      pointHistory.map(h => [h.user_id, h.delta, h.reason, h.by_user_id || '', h.created_at])
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="audit-points-${req.guildId}-${Date.now()}.csv"`);
    res.send(`\uFEFF${csv}\n`);
  });

  router.get('/admin/audit-log/export-events.:format', (req, res) => {
    const format = req.params.format;
    if (format !== 'csv' && format !== 'json') return res.status(404).send('Unsupported format');

    const eventFilter = db.ALL_AUDIT_EVENTS.includes(req.query.event) ? req.query.event : null;
    const events = db.getServerAuditLog(req.guildId, { eventType: eventFilter, limit: 5000 });

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="audit-log-events-${req.guildId}-${Date.now()}.json"`);
      return res.send(JSON.stringify(events, null, 2));
    }

    const header = ['id', 'event_type', 'actor_id', 'target_id', 'details', 'created_at'];
    const rows = events.map((e) => [e.id, e.event_type, e.actor_id || '', e.target_id || '', e.details ? JSON.stringify(e.details) : '', e.created_at]);
    const csv = toCsv(header, rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="audit-log-events-${req.guildId}-${Date.now()}.csv"`);
    res.send(`\uFEFF${csv}`);
  });

};
