'use strict';
module.exports = function registerAdminRoutes(router, ctx) {
  const { db, setFlash } = ctx;
  const MAX_QUESTS = 10;
  const METRICS = ['messages', 'voice_minutes'];
  const invalidate = (guildId) => { try { require('../../../utils/questEngine').invalidate(guildId); } catch { /* الكاش ينتهي خلال 60ث على أي حال */ } };

  router.get('/admin/quests', (req, res) => {
    res.render('admin/quests', { title: res.locals.t('admin.quests.title'), quests: db.getQuests(req.guildId) });
  });

  router.post('/admin/quests/add', (req, res) => {
    const t = res.locals.t;
    const title = String(req.body.title || '').trim();
    const metric = req.body.metric === undefined ? 'messages' : String(req.body.metric);
    const target = Number(req.body.target);
    const reward = req.body.reward === undefined || req.body.reward === '' ? 0 : Number(req.body.reward);
    if (!METRICS.includes(metric) || !title || title.length > 60 || !Number.isInteger(target) || target < 1 || target > 10000 || !Number.isInteger(reward) || reward < 0 || reward > 1000) {
      setFlash(req, 'error', t('admin.quests.flash.invalid'));
      return res.redirect('/admin/quests');
    }
    if (db.countQuests(req.guildId) >= MAX_QUESTS) {
      setFlash(req, 'error', t('admin.quests.flash.limit'));
      return res.redirect('/admin/quests');
    }
    db.createQuest(req.guildId, { title, metric, target, rewardPoints: reward }, req.session?.user?.id);
    invalidate(req.guildId);
    setFlash(req, 'success', t('admin.quests.flash.added'));
    res.redirect('/admin/quests');
  });

  router.post('/admin/quests/:id/toggle', (req, res) => {
    const id = parseInt(req.params.id, 10);
    const q = db.getQuests(req.guildId).find(x => x.id === id);
    if (!q) { setFlash(req, 'error', res.locals.t('admin.quests.flash.notFound')); return res.redirect('/admin/quests'); }
    db.setQuestActive(id, req.guildId, !q.active);
    invalidate(req.guildId);
    res.redirect('/admin/quests');
  });

  router.post('/admin/quests/:id/remove', (req, res) => {
    const ok = db.removeQuest(parseInt(req.params.id, 10), req.guildId);
    invalidate(req.guildId);
    setFlash(req, ok ? 'success' : 'error', res.locals.t(ok ? 'admin.quests.flash.removed' : 'admin.quests.flash.notFound'));
    res.redirect('/admin/quests');
  });
};
