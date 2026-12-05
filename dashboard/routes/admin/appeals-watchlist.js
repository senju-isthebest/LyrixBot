'use strict';

const { logError } = require('../../services/errorTracking');

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  router.get('/admin/appeals', (req, res) => {
    const statusFilter = ['pending', 'approved', 'denied'].includes(req.query.status) ? req.query.status : null;
    const appeals = db.getGuildBanAppeals(req.guildId, statusFilter);
    res.render('admin/appeals', { title: res.locals.t('page.appeals'), appeals, statusFilter });
  });

  router.post('/admin/appeals/:id/approve', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const note = (req.body.note || '').trim() || null;
    const appeal = db.getBanAppealById(id);

    if (!appeal || appeal.guild_id !== req.guildId) {
      setFlash(req, 'error', res.locals.t('flash.appeals.notFound'));
      return res.redirect('/admin/appeals');
    }

    const reviewer = req.session.user?.id || 'dashboard';
    const resolved = db.resolveBanAppeal(id, req.guildId, 'approved', reviewer, note);
    if (!resolved) {
      setFlash(req, 'error', res.locals.t('flash.appeals.alreadyProcessed'));
      return res.redirect('/admin/appeals');
    }
    try {
      await discordApi.removeGuildBan(req.guildId, appeal.user_id);
    } catch (err) {
      if (err?.statusCode !== 404) {
        const errorId = logError('BanAppealUnban', err, { guildId: req.guildId, appealId: id, userId: appeal.user_id });
        db.revertBanAppealClaim(id, req.guildId, reviewer);
        setFlash(req, 'error', `${res.locals.t('flash.appeals.unbanFailed')} [${res.locals.t('errors.500.errorId')}: ${errorId}]`);
        return res.redirect('/admin/appeals');
      }
    }
    setFlash(req, 'success', res.locals.t('flash.appeals.approved'));
    res.redirect('/admin/appeals');
  });

  router.post('/admin/appeals/:id/deny', (req, res) => {
    const id = parseInt(req.params.id, 10);
    const note = (req.body.note || '').trim() || null;
    const resolved = db.resolveBanAppeal(id, req.guildId, 'denied', req.session.user?.id || 'dashboard', note);
    setFlash(req, resolved ? 'success' : 'error', res.locals.t(resolved ? 'flash.appeals.denied' : 'flash.appeals.alreadyProcessed'));
    res.redirect('/admin/appeals');
  });

  router.get('/admin/watchlist', (req, res) => {
    const watchlist = db.getWatchlist(req.guildId);
    res.render('admin/watchlist', { title: res.locals.t('page.watchlist'), watchlist });
  });

  router.post('/admin/watchlist/:userId/remove', (req, res) => {
    const removed = db.removeFromWatchlist(req.guildId, req.params.userId);
    setFlash(req, removed ? 'success' : 'error', res.locals.t(removed ? 'flash.appeals.removed' : 'flash.appeals.memberNotInList'));
    res.redirect('/admin/watchlist');
  });

  router.get('/admin/redeem-codes', (req, res) => {
    const codes = db.getGuildRedeemCodes(req.guildId);
    res.render('admin/redeem-codes', { title: res.locals.t('page.redeemCodes'), codes });
  });

  router.post('/admin/redeem-codes/add', (req, res) => {
    const code = (req.body.code || '').trim().toUpperCase() || Math.random().toString(36).slice(2, 10).toUpperCase();
    const points = parseInt(req.body.points, 10);
    const maxUses = parseInt(req.body.max_uses, 10) || 1;
    const expiresInDays = parseInt(req.body.expires_in_days, 10);
    const expiresAt = expiresInDays ? new Date(Date.now() + expiresInDays * 86_400_000).toISOString() : null;

    if (!points) {
      setFlash(req, 'error', res.locals.t('flash.appeals.invalidPoints'));
      return res.redirect('/admin/redeem-codes');
    }

    db.createRedeemCode(req.guildId, code, points, maxUses, expiresAt, req.session.user?.id);
    setFlash(req, 'success', res.locals.t('flash.appeals.codeCreated', { code }));
    res.redirect('/admin/redeem-codes');
  });

  router.post('/admin/redeem-codes/:id/remove', (req, res) => {
    const removed = db.deleteRedeemCode(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, removed ? 'success' : 'error', res.locals.t(removed ? 'flash.common.deleted' : 'flash.appeals.codeNotFound'));
    res.redirect('/admin/redeem-codes');
  });

};
