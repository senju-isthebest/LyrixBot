'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;
  const { OWNER_IDS } = require('../../../utils/config');

  router.get('/admin/job-health', (req, res) => {
    if (!OWNER_IDS.includes(req.session.user.id)) {
      return res.status(403).render('errors/403', { title: '403', message: 'هذي الصفحة مخصّصة لمالك البوت فقط — تعرض بيانات كل السيرفرات المتصلة.' });
    }
    const jobs = db.getAllJobHealth();
    res.render('admin/job-health', { title: '💓 صحة المهام الخلفية', jobs });
  });

  router.get('/admin/data-retention', (req, res) => {
    const requests = db.getPendingDeletionRequests(req.guildId);
    res.render('admin/data-retention', { title: '🗄️ الاحتفاظ بالبيانات', requests });
  });

  router.post('/admin/data-retention/:id/approve', csrfProtection, adminActionLimiter, (req, res) => {
    const ok = db.executeDataDeletion(parseInt(req.params.id, 10), req.session.user.id, req.guildId);
    setFlash(req, ok ? 'success' : 'error', ok ? 'تم حذف/إخفاء هوية البيانات بنجاح.' : 'تعذّر تنفيذ الطلب (قد يكون اتحسم مسبقاً).');
    res.redirect('/admin/data-retention');
  });

};
