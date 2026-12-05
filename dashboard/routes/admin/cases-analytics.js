'use strict';

const { toCsv } = require('../../../utils/csv');

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  router.get('/admin/cases', (req, res) => {
    const cases = db.getRecentModCases(req.guildId, 100);
    res.render('admin/cases', { title: '📋 قضايا الإشراف', cases });
  });

  router.get('/admin/member-timeline', (req, res) => {
    const { getMemberTimeline, isSnowflake } = require('../../../utils/memberTimeline');
    const raw = (req.query.user || '').toString().trim();
    const searched = raw !== '';
    const valid = isSnowflake(raw);
    const timeline = valid ? getMemberTimeline(req.guildId, raw) : null;
    res.render('admin/member-timeline', { title: res.locals.t('admin.timeline.title'), raw: raw.slice(0, 40), searched, valid, timeline });
  });

  router.post('/admin/cases/:number/reason', (req, res) => {
    const number = parseInt(req.params.number, 10);
    const reason = (req.body.reason || '').trim();
    const updated = db.updateModCaseReason(req.guildId, number, reason);
    setFlash(req, updated ? 'success' : 'error', updated ? 'تم تحديث السبب.' : 'ما لقيت هذي القضية.');
    res.redirect('/admin/cases');
  });

  const { buildSparklineSVG, buildBarChartSVG } = require('../../services/sparkline');

  const analytics = require('../../../utils/analyticsService');

  router.get('/admin/analytics', (req, res) => {
    const guildId = req.guildId;
    const rangeDays = analytics.normalizeRange(req.query.days);
    const data = analytics.getAnalytics(guildId, rangeDays);
    const sum = (arr) => arr.reduce((a, b) => a + b, 0);

    const modActionsByType = db.getModActionsByType(guildId, rangeDays);
    const pointsDistribution = db.getPointsDistribution(guildId);
    const ticketsByDepartment = db.getTicketVolumeByDepartment(guildId);
    const hasActivityData = data.messagesByDay.some(n => n > 0) || data.voiceByDay.some(n => n > 0);

    const stats = {
      totalJoins30d: sum(data.joinsByDay),
      totalLeaves30d: sum(data.leavesByDay),
      totalModActions30d: sum(data.casesByDay),
      totalWarnings: db.getRecentWarnings(guildId, 10000).length,
      totalTickets: db.getTicketStats(guildId),
      totalSuggestions: db.getRecentSuggestions(guildId, 10000).length,
      totalMembers: db.getLeaderboard(guildId, 1000).length,
    };

    res.render('admin/analytics', {
      title: '📊 التحليلات',
      rangeDays,
      growthSVG: buildSparklineSVG(data.cumulativeNet, { color: '#2ee6a8' }),
      modActionsSVG: buildSparklineSVG(data.casesByDay, { color: '#ff5470' }),
      joinsSVG: buildSparklineSVG(data.joinsByDay, { color: '#2cb1ff' }),
      leavesSVG: buildSparklineSVG(data.leavesByDay, { color: '#ff9f43' }),
      messagesSVG: buildSparklineSVG(data.messagesByDay, { color: '#f5a623' }),
      voiceSVG: buildSparklineSVG(data.voiceByDay, { color: '#a78bfa' }),
      modActionsByTypeSVG: buildBarChartSVG(modActionsByType.map(r => ({ label: r.label, value: r.value })), { color: '#ff5470' }),
      pointsDistributionSVG: buildBarChartSVG(pointsDistribution, { color: '#2ee6a8' }),
      ticketsByDepartmentSVG: buildBarChartSVG(ticketsByDepartment.slice(0, 8).map(r => ({ label: r.label, value: r.value })), { color: '#2cb1ff' }),
      hasActivityData,
      stats, staffPerformance: data.staff, ticketRating: db.getAverageTicketRating(guildId),
      comparison: data.comparison, retention: data.retention, engagement: data.engagement,
    });
  });

  const CSV_EXPORTERS = {
    'mod-actions-by-type': (guildId, days) => {
      const rows = db.getModActionsByType(guildId, days);
      return { filename: 'mod-actions-by-type', header: ['action_type', 'count'], rows: rows.map(r => [r.label, r.value]) };
    },
    'tickets-by-department': (guildId) => {
      const rows = db.getTicketVolumeByDepartment(guildId);
      return { filename: 'tickets-by-department', header: ['department', 'ticket_count'], rows: rows.map(r => [r.label, r.value]) };
    },
    'points-distribution': (guildId) => {
      const rows = db.getPointsDistribution(guildId);
      return { filename: 'points-distribution', header: ['points_range', 'member_count'], rows: rows.map(r => [r.label, r.value]) };
    },
    'growth': (guildId, days) => {
      const d = analytics.getAnalytics(guildId, days);
      return { filename: 'growth', header: ['date', 'joins', 'leaves', 'net', 'mod_cases', 'messages', 'voice_minutes'],
        rows: d.window.dayList.map((day, i) => [day, d.joinsByDay[i], d.leavesByDay[i], d.joinsByDay[i] - d.leavesByDay[i], d.casesByDay[i], d.messagesByDay[i], d.voiceByDay[i]]) };
    },
    'period-comparison': (guildId, days) => {
      const d = analytics.getAnalytics(guildId, days);
      return { filename: 'period-comparison', header: ['metric', 'current', 'previous', 'change_pct'],
        rows: d.comparison.map(m => [m.key, m.current, m.previous, m.change === null ? '' : m.change]) };
    },
    'daily-activity': (guildId, days) => {
      const rows = db.getDailyActivity(guildId, days);
      return { filename: 'daily-activity', header: ['date', 'message_count', 'voice_minutes'], rows: rows.map(r => [r.date, r.message_count, r.voice_minutes]) };
    },
  };

  router.get('/admin/analytics/export/:dataset.csv', (req, res) => {
    const exporter = Object.prototype.hasOwnProperty.call(CSV_EXPORTERS, req.params.dataset) ? CSV_EXPORTERS[req.params.dataset] : null;
    if (!exporter) return res.status(404).send('Unknown dataset');
    const rangeDays = analytics.normalizeRange(req.query.days);
    const { filename, header, rows } = exporter(req.guildId, rangeDays);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
    res.send(`\uFEFF${toCsv(header, rows)}`); // BOM حتى إكسل يفتح العربي صح
  });

};
