'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  router.get('/admin/invites', async (req, res) => {
    const leaderboard = db.getInviteLeaderboard(req.guildId, 25);
    const enriched = await Promise.all(leaderboard.map(async (row) => {
      const member = await discordApi.getGuildMember(req.guildId, row.inviter_id).catch(() => null);
      return { ...row, tag: member?.user ? `${member.user.username}` : row.inviter_id };
    }));

    res.render('admin/invites', {
      title: res.locals.t('nav.invites'),
      leaderboard: enriched,
    });
  });

  const WEBHOOK_EVENT_TYPES = ['application', 'antinuke', 'ticket', 'modaction', 'suggestion'];

  router.get('/admin/webhooks', (req, res) => {
    const relays = db.getWebhookRelays(req.guildId);
    res.render('admin/webhooks', {
      title: res.locals.t('nav.webhooks'),
      relays, eventTypes: WEBHOOK_EVENT_TYPES,
    });
  });

  router.post('/admin/webhooks/add', (req, res) => {
    const url = (req.body.url || '').trim();
    const label = (req.body.label || '').trim().slice(0, 60);
    const events = Array.isArray(req.body.events) ? req.body.events : (req.body.events ? [req.body.events] : []);
    const validEvents = events.filter(e => WEBHOOK_EVENT_TYPES.includes(e));

    if (!/^https?:\/\/.+/.test(url)) {
      setFlash(req, 'error', 'رابط الويبهوك غير صحيح.');
      return res.redirect('/admin/webhooks');
    }

    db.addWebhookRelay(req.guildId, url, validEvents, label || null);
    setFlash(req, 'success', 'تم إضافة الويبهوك.');
    res.redirect('/admin/webhooks');
  });

  router.post('/admin/webhooks/:id/toggle', (req, res) => {
    const relays = db.getWebhookRelays(req.guildId);
    const relay = relays.find(r => r.id === parseInt(req.params.id, 10));
    if (relay) db.toggleWebhookRelay(relay.id, req.guildId, !relay.enabled);
    res.json({ ok: true, enabled: relay ? !relay.enabled : false });
  });

  router.post('/admin/webhooks/:id/remove', (req, res) => {
    const removed = db.removeWebhookRelay(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, removed ? 'success' : 'error', removed ? 'تم حذف الويبهوك.' : 'ما لقيت هذا الويبهوك.');
    res.redirect('/admin/webhooks');
  });

};
