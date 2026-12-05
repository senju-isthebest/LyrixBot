'use strict';

const { logError } = require('../../services/errorTracking');

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, setFlash } = ctx;

  async function loadRolesAndTiers(req, res) {
    const tiers = db.getPromotionTiers(req.guildId);
    let roles = [];
    let apiError = null;
    try {
      roles = (await discordApi.getGuildRoles(req.guildId)) || [];
      roles = roles.filter(r => r.name !== '@everyone').sort((a, b) => b.position - a.position);
    } catch (err) {
      const errorId = logError('PromotionTiersList', err, { guildId: req.guildId });
      apiError = `${err.message} [${res.locals.t('errors.500.errorId')}: ${errorId}]`;
    }
    return { tiers, roles, apiError };
  }

  router.get('/admin/promotion-tiers', async (req, res) => {
    const { tiers, roles, apiError } = await loadRolesAndTiers(req, res);
    const roleNameById = new Map(roles.map(r => [String(r.id), r.name]));
    const rows = tiers.map((t, i) => ({ ...t, index: i, roleName: roleNameById.get(String(t.role_id)) || null }));
    res.render('admin/promotion-tiers', {
      title: res.locals.t('admin.promotionTiers.title'),
      rows, roles, apiError,
    });
  });

  router.post('/admin/promotion-tiers/create', async (req, res) => {
    const name = String(req.body.name || '').trim();
    const roleId = String(req.body.role_id || '').trim();
    const pointsRaw = String(req.body.points_required ?? '').trim();
    const pointsRequired = pointsRaw === '' ? null : Number(pointsRaw); // فاضي = null = أعلى رتبة

    if (!name || !roleId) {
      setFlash(req, 'error', res.locals.t('admin.promotionTiers.errMissingFields'));
      return res.redirect('/admin/promotion-tiers');
    }
    if (pointsRaw !== '' && (!Number.isFinite(pointsRequired) || pointsRequired < 0)) {
      setFlash(req, 'error', res.locals.t('admin.promotionTiers.errInvalidPoints'));
      return res.redirect('/admin/promotion-tiers');
    }

    const tiers = db.getPromotionTiers(req.guildId);
    tiers.push({ name, role_id: roleId, points_required: pointsRequired });
    db.setPromotionTiers(req.guildId, tiers);
    setFlash(req, 'success', res.locals.t('admin.promotionTiers.addedOk'));
    res.redirect('/admin/promotion-tiers');
  });

  router.post('/admin/promotion-tiers/:index/update', (req, res) => {
    const idx = Number(req.params.index);
    const name = String(req.body.name || '').trim();
    const roleId = String(req.body.role_id || '').trim();
    const pointsRaw = String(req.body.points_required ?? '').trim();
    const pointsRequired = pointsRaw === '' ? null : Number(pointsRaw);

    const tiers = db.getPromotionTiers(req.guildId);
    if (!Number.isInteger(idx) || idx < 0 || idx >= tiers.length) {
      setFlash(req, 'error', res.locals.t('admin.promotionTiers.errNotFound'));
      return res.redirect('/admin/promotion-tiers');
    }
    if (!name || !roleId) {
      setFlash(req, 'error', res.locals.t('admin.promotionTiers.errMissingFields'));
      return res.redirect('/admin/promotion-tiers');
    }
    if (pointsRaw !== '' && (!Number.isFinite(pointsRequired) || pointsRequired < 0)) {
      setFlash(req, 'error', res.locals.t('admin.promotionTiers.errInvalidPoints'));
      return res.redirect('/admin/promotion-tiers');
    }

    tiers[idx] = { name, role_id: roleId, points_required: pointsRequired };
    db.setPromotionTiers(req.guildId, tiers);
    setFlash(req, 'success', res.locals.t('admin.promotionTiers.savedOk'));
    res.redirect('/admin/promotion-tiers');
  });

  router.post('/admin/promotion-tiers/:index/delete', (req, res) => {
    const idx = Number(req.params.index);
    const tiers = db.getPromotionTiers(req.guildId);
    if (!Number.isInteger(idx) || idx < 0 || idx >= tiers.length) {
      setFlash(req, 'error', res.locals.t('admin.promotionTiers.errNotFound'));
      return res.redirect('/admin/promotion-tiers');
    }
    tiers.splice(idx, 1);
    db.setPromotionTiers(req.guildId, tiers);
    setFlash(req, 'success', res.locals.t('admin.promotionTiers.deletedOk'));
    res.redirect('/admin/promotion-tiers');
  });

  router.post('/admin/promotion-tiers/:index/move', (req, res) => {
    const idx = Number(req.params.index);
    const direction = req.body.direction === 'up' ? -1 : req.body.direction === 'down' ? 1 : 0;
    const tiers = db.getPromotionTiers(req.guildId);
    const targetIdx = idx + direction;

    if (!Number.isInteger(idx) || idx < 0 || idx >= tiers.length || targetIdx < 0 || targetIdx >= tiers.length) {
      return res.redirect('/admin/promotion-tiers');
    }
    [tiers[idx], tiers[targetIdx]] = [tiers[targetIdx], tiers[idx]];
    db.setPromotionTiers(req.guildId, tiers);
    res.redirect('/admin/promotion-tiers');
  });
};
