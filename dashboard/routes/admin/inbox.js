'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, setFlash } = ctx;

  router.get('/admin/inbox', (req, res) => {
    const pendingActions = db.getPendingActionItems(req.guildId);
    const events = db.getInboxItems(req.guildId, { limit: 100 });
    res.render('admin/inbox', { title: '🔔 صندوق الوارد', pendingActions, events });
  });

  router.post('/admin/inbox/:id/read', (req, res) => {
    db.markInboxItemRead(parseInt(req.params.id, 10), req.guildId);
    res.redirect('/admin/inbox');
  });

  router.post('/admin/inbox/mark-all-read', (req, res) => {
    const count = db.markAllInboxRead(req.guildId);
    setFlash(req, 'success', `تم تعليم ${count} إشعار كمقروء.`);
    res.redirect('/admin/inbox');
  });
};
