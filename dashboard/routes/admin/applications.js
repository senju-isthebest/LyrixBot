'use strict';

const { logError } = require('../../services/errorTracking');
const { botT } = require('../../../utils/botI18n');
const { isChannelInGuild } = require('../../services/guildChannelGuard');

module.exports = function registerAdminRoutes(router, ctx) {
  const applyTypes = require('../../../utils/applyTypes');
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  function pushNotification(guildId, title, body, level = 'info') {
    db.addNotification(guildId, null, title, body, level);
    broadcast('notification', { title, body, level }, guildId);
  }

  router.get('/admin/applications', (req, res) => {
    const pendingByType = {};
    const Types = applyTypes.typesMapForAdmin(req.guildId);
    for (const key of Object.keys(Types)) {
      pendingByType[key] = db.getPendingApplicationsByType(req.guildId, key)
        .map(a => ({ ...a, answers: JSON.parse(a.answers) }));
    }
    const unpublished = db.getUnpublishedAcceptedApplications(req.guildId);
    const applySettings = db.getApplySettings(req.guildId);
    const blacklist = db.getBlacklist(req.guildId);

    res.render('admin/applications', {
      title: res.locals.t('admin.applications.title'),
      pendingByType, Types, unpublished, applySettings, blacklist,
    });
  });

  router.post('/admin/applications/:id/decide', async (req, res) => {
    const applicationId = parseInt(req.params.id, 10);
    if (!['accept', 'reject'].includes(req.body.decision)) {
      setFlash(req, 'error', res.locals.t('flash.applications.invalidDecision'));
      return res.redirect('/admin/applications');
    }
    const reason = (req.body.reason || '').toString().slice(0, 300) || null;

    const result = await require('../../services/applicationDecision').decideApplication({
      db, discordApi, guildId: req.guildId, applicationId, decision: req.body.decision, reason, actorId: req.session.user.id,
    });
    if (!result.ok) {
      if (result.code === 'not_found') setFlash(req, 'error', res.locals.t('flash.applications.notFound'));
      else setFlash(req, 'warning', res.locals.t('flash.applications.processedByOther'));
      return res.redirect('/admin/applications');
    }
    const { accepted, roleAssigned } = result;

    setFlash(req, 'success', accepted
      ? res.locals.t(roleAssigned ? 'flash.applications.acceptedRole' : 'flash.applications.acceptedNoRole')
      : res.locals.t('flash.applications.rejected'));
    res.redirect('/admin/applications');
  });

  router.post('/admin/applications/publish', async (req, res) => {
    if (db.getUnpublishedAcceptedApplications(req.guildId).length === 0) {
      setFlash(req, 'info', res.locals.t('flash.applications.noNewAccepted'));
      return res.redirect('/admin/applications');
    }

    let claimed = [];
    try {
      const { getResultsChannelId } = require('../../../utils/applyConfig');
      const resultsChannelId = getResultsChannelId(req.guildId);
      if (!(await isChannelInGuild(discordApi, req.guildId, resultsChannelId))) {
        setFlash(req, 'error', res.locals.t('flash.applications.noAnnounceChannel'));
        return res.redirect('/admin/applications');
      }

      claimed = db.claimUnpublishedAcceptedApplications(req.guildId);
      if (claimed.length === 0) {
        setFlash(req, 'info', res.locals.t('flash.applications.noNewAcceptedRace'));
        return res.redirect('/admin/applications');
      }

      const lines = claimed.map((app, i) => `**${i + 1}•** <@${app.user_id}>`);
      const embed = {
        title: botT(req.guildId, 'apps.publishTitle'),
        description: lines.join('\n--- \n'),
        color: 0xFFD700,
        footer: { text: botT(req.guildId, 'apps.publishFooter', { n: claimed.length }) },
        timestamp: new Date().toISOString(),
      };
      try {
        await discordApi.sendChannelMessage(resultsChannelId, {
          content: '@everyone', embeds: [embed], allowed_mentions: { parse: ['everyone'] },
        });
      } catch (sendErr) {
        db.releaseApplicationsClaim(claimed.map(a => a.id), req.guildId);
        claimed = [];
        throw sendErr;
      }
      db.addActivityFeedEntry(req.guildId, botT(req.guildId, 'apps.feedPublished', { n: claimed.length }), '📢');
      pushNotification(req.guildId, botT(req.guildId, 'apps.notifTitle'), botT(req.guildId, 'apps.notifBody', { n: claimed.length }), 'success');
      setFlash(req, 'success', res.locals.t('flash.applications.published', { n: claimed.length }));
    } catch (err) {
      const errorId = logError('ApplicationsPublish', err, { guildId: req.guildId });
      setFlash(req, 'error', res.locals.t('flash.applications.publishFailed') + ` [${res.locals.t('errors.500.errorId')}: ${errorId}]`);
    }
    res.redirect('/admin/applications');
  });

  router.post('/admin/applications/toggle', async (req, res) => {
    const isOpen = req.body.state === 'open';
    db.setApplyOpen(req.guildId, isOpen);

    const settings = db.getApplySettings(req.guildId);
    let panelUpdated = false;
    if (settings.panel_channel_id && settings.panel_message_id) {
      try {
        await discordApi.editChannelMessage(settings.panel_channel_id, settings.panel_message_id, {
          components: applyTypes.panelButtonRows(applyTypes.getApplicableTypes(req.guildId), isOpen),
        });
        panelUpdated = true;
      } catch { /* البانل غير موجود، تجاهل */ }
    }

    if (isOpen) {
      try {
        const { getResultsChannelId } = require('../../../utils/applyConfig');
        const resultsChannelId = getResultsChannelId(req.guildId);
        if (!(await isChannelInGuild(discordApi, req.guildId, resultsChannelId))) {
          throw new Error('public results channel does not belong to this guild');
        }
        await discordApi.sendChannelMessage(resultsChannelId, {
          embeds: [{ title: botT(req.guildId, 'apps.reopenTitle'), description: botT(req.guildId, 'apps.reopenBody'), color: 0x57F287 }],
        });
      } catch { /* تجاهل */ }
    }

    db.addActivityFeedEntry(req.guildId, botT(req.guildId, isOpen ? 'apps.feedOpened' : 'apps.feedClosed'), isOpen ? '🔓' : '🔒');
    pushNotification(req.guildId, botT(req.guildId, isOpen ? 'apps.notifOpened' : 'apps.notifClosed'), null, isOpen ? 'success' : 'warning');

    setFlash(req, 'success', isOpen
      ? res.locals.t(panelUpdated ? 'flash.applications.openedButtons' : 'flash.applications.opened')
      : res.locals.t(panelUpdated ? 'flash.applications.closedButtons' : 'flash.applications.closed'));
    res.redirect('/admin/applications');
  });

  router.post('/admin/applications/blacklist', (req, res) => {
    const userId = String(req.body.userId || '').trim();
    if (!/^\d{15,25}$/.test(userId)) {
      setFlash(req, 'error', res.locals.t('flash.applications.invalidUserId'));
      return res.redirect('/admin/applications');
    }
    db.addToBlacklist(userId, req.guildId, String(req.body.reason || botT(req.guildId, 'mod.reasonUnspecified')).slice(0, 300), req.session.user.id);
    setFlash(req, 'success', res.locals.t('flash.applications.blacklisted'));
    res.redirect('/admin/applications');
  });

  router.post('/admin/applications/blacklist/:userId/remove', (req, res) => {
    db.removeFromBlacklist(req.params.userId, req.guildId);
    setFlash(req, 'success', res.locals.t('flash.applications.unblacklisted'));
    res.redirect('/admin/applications');
  });

};
