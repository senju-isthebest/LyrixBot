'use strict';

const { toCsv } = require('../../../utils/csv');

module.exports = function registerAdminRoutes(router, ctx) {
  const { db } = ctx;

  router.get('/admin/command-usage', (req, res) => {
    const rangeDays = [7, 30, 90].includes(parseInt(req.query.days, 10)) ? parseInt(req.query.days, 10) : 30;
    const stats = db.getCommandUsageStats(req.guildId, rangeDays);
    const recentErrors = db.getRecentCommandErrors(req.guildId, 20);

    const totals = stats.reduce((acc, s) => ({
      uses: acc.uses + s.uses,
      errors: acc.errors + s.errors,
    }), { uses: 0, errors: 0 });

    res.render('admin/command-usage', {
      title: '📟 استخدام الأوامر',
      rangeDays,
      stats,
      recentErrors,
      totalUses: totals.uses,
      totalErrors: totals.errors,
      overallErrorRate: totals.uses > 0 ? Math.round((totals.errors / totals.uses) * 1000) / 10 : 0,
    });
  });

  router.get('/admin/command-usage/export.csv', (req, res) => {
    const rangeDays = [7, 30, 90].includes(parseInt(req.query.days, 10)) ? parseInt(req.query.days, 10) : 30;
    const stats = db.getCommandUsageStats(req.guildId, rangeDays);
    const header = ['command', 'uses', 'errors', 'error_rate_percent', 'avg_latency_ms'];
    const rows = stats.map((s) => [s.command_name, s.uses, s.errors, s.errorRate, s.avgLatencyMs]);
    const csv = toCsv(header, rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="command-usage.csv"');
    res.send(`\uFEFF${csv}`);
  });
};
