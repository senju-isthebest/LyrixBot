const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { listBotGuilds, listManageableSharedGuilds } = require('../services/discordApi');
const { getLiveStatus } = require('../services/telemetry');
const { logError } = require('../services/errorTracking');
const db = require('../../utils/database');
const { OWNER_IDS } = require('../../utils/config');
const { computeSetupCompletion } = require('../../utils/setupCompletion');

function computeIntegrationsFailing(integrations) {
  if (!integrations) return 0;
  return integrations.rssFailing + integrations.streamsFailing + integrations.webhooksFailing;
}

router.get('/owner/overview', requireAuth, async (req, res) => {
  if (!OWNER_IDS.includes(req.session.user.id)) return res.status(403).render('errors/403', { title: '403' });
  try {
    const guilds = await listBotGuilds();
    let manageableIds = new Set();
    try {
      const manageable = await listManageableSharedGuilds(req.session.user.accessToken);
      manageableIds = new Set(manageable.map(g => g.id));
    } catch { }

    const sevenDaysAgo = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 19).replace('T', ' ');

    const integrationsByGuild = new Map(
      db.getFleetIntegrationsHealthSummary().map(row => [row.guild_id, row])
    );
    const failingJobsCount = db.getAllJobHealth().filter(j => j.consecutive_failures >= 3).length;

    const guildSummary = guilds.map(guild => {
      const branded = !!db.getGuildBotProfile(guild.id);
      const pendingBranding = db.db.prepare("SELECT COUNT(*) AS count FROM bot_profile_requests WHERE guild_id = ? AND status IN ('pending','failed')").get(guild.id).count;
      const pendingDeletion = db.db.prepare("SELECT COUNT(*) AS count FROM data_deletion_requests WHERE guild_id = ? AND status = 'pending'").get(guild.id).count;
      const pendingApplications = db.db.prepare("SELECT COUNT(*) AS count FROM applications WHERE guild_id = ? AND status = 'pending'").get(guild.id).count;
      const recentActivityCount = db.db.prepare('SELECT COUNT(*) AS count FROM server_audit_log WHERE guild_id = ? AND created_at >= ?').get(guild.id, sevenDaysAgo).count;
      const setup = computeSetupCompletion(guild.id, branded);
      const setupMissing = setup.missing.map(k => res.locals.t(`common.setupMissing.${k}`));
      const integrations = integrationsByGuild.get(guild.id);
      const integrationsFailing = computeIntegrationsFailing(integrations);

      return {
        ...guild,
        branded,
        pendingBranding,
        pendingDeletion,
        pendingApplications,
        totalPending: pendingBranding + pendingDeletion + pendingApplications,
        recentActivityCount,
        setupPercent: setup.percent,
        setupMissing,
        canEnterWorkspace: manageableIds.has(guild.id),
        integrationsFailing,
      };
    });

    res.render('admin/multi-guild-overview', {
      title: 'Multi-guild overview',
      guilds: guildSummary,
      status: getLiveStatus(),
      failingJobsCount,
      csrfToken: res.locals.csrfToken,
    });
  } catch (err) {
    const errorId = logError('OwnerOverview', err, { userId: req.session?.user?.id });
    res.status(500).render('errors/500', { title: '500', message: 'Could not load the multi-guild overview.', errorId });
  }
});

module.exports = router;
module.exports.computeIntegrationsFailing = computeIntegrationsFailing; // للاختبار المباشر بدون تشغيل خادم كامل
