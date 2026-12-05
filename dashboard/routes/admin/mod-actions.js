'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, setFlash } = ctx;
  const { parseDurationToMs } = require('../../../utils/timeParser');
  const { clampReason, MIN_TEMPBAN_MS, MAX_TEMPBAN_MS } = require('../../../utils/moderation');

  const ACTIONS = ['warn', 'timeout', 'untimeout', 'kick', 'ban', 'unban'];
  const SNOWFLAKE_RE = /^\d{15,25}$/;
  const MIN_TIMEOUT_MS = 60_000;
  const MAX_TIMEOUT_MS = 28 * 86_400_000; // حد ديسكورد للتايم آوت

  function parseTarget(raw) {
    const text = String(raw || '').trim();
    const mention = /^<@!?(\d{15,25})>$/.exec(text);
    const id = mention ? mention[1] : text;
    return SNOWFLAKE_RE.test(id) ? id : null;
  }

  router.get('/admin/mod-actions', (req, res) => {
    res.render('admin/mod-actions', {
      title: res.locals.t('nav.modActions'),
      requests: db.getModActionRequests(req.guildId, 50),
      tempBans: db.getTempBansForGuild(req.guildId, 50),
      actions: ACTIONS,
    });
  });

  router.post('/admin/mod-actions/submit', (req, res) => {
    const t = res.locals.t;
    const fail = (key) => { setFlash(req, 'error', t(key)); return res.redirect('/admin/mod-actions'); };

    const action = String(req.body.action || '');
    if (!ACTIONS.includes(action)) return fail('admin.modActions.flash.invalidAction');

    const targetUserId = parseTarget(req.body.target);
    if (!targetUserId) return fail('admin.modActions.flash.invalidTarget');
    if (targetUserId === req.session.user.id) return fail('admin.modActions.flash.self');

    const durationInput = String(req.body.duration || '').trim().slice(0, 20);
    let storedDuration = null;
    if (action === 'timeout') {
      if (!durationInput) return fail('admin.modActions.flash.durationRequired');
      const ms = parseDurationToMs(durationInput);
      if (!ms || ms < MIN_TIMEOUT_MS || ms > MAX_TIMEOUT_MS) return fail('admin.modActions.flash.durationInvalid');
      storedDuration = durationInput;
    } else if (action === 'ban' && durationInput) {
      const ms = parseDurationToMs(durationInput);
      if (!ms || ms < MIN_TEMPBAN_MS || ms > MAX_TEMPBAN_MS) return fail('admin.modActions.flash.durationInvalid');
      storedDuration = durationInput;
    }

    const deleteDays = action === 'ban' ? Math.min(7, Math.max(0, parseInt(req.body.delete_days, 10) || 0)) : 0;
    const created = db.createModActionRequest({
      guildId: req.guildId, actorId: req.session.user.id, action, targetUserId,
      reason: clampReason(req.body.reason), durationInput: storedDuration, deleteDays,
    });
    if (created.full) return fail('admin.modActions.flash.full');
    if (created.duplicate) return fail('admin.modActions.flash.duplicate');
    setFlash(req, 'success', t('admin.modActions.flash.queued'));
    res.redirect('/admin/mod-actions');
  });

  router.post('/admin/mod-actions/tempbans/:id/unban', (req, res) => {
    const t = res.locals.t;
    const row = db.getTempBanById(parseInt(req.params.id, 10));
    if (!row || row.guild_id !== req.guildId || row.status !== 'active') {
      setFlash(req, 'error', t('admin.modActions.flash.notFound'));
      return res.redirect('/admin/mod-actions');
    }
    const created = db.createModActionRequest({
      guildId: req.guildId, actorId: req.session.user.id, action: 'unban', targetUserId: row.user_id,
      reason: 'رفع الحظر المؤقت يدوياً من لوحة التحكم',
    });
    if (created.full) { setFlash(req, 'error', t('admin.modActions.flash.full')); return res.redirect('/admin/mod-actions'); }
    if (created.duplicate) { setFlash(req, 'error', t('admin.modActions.flash.duplicate')); return res.redirect('/admin/mod-actions'); }
    setFlash(req, 'success', t('admin.modActions.flash.unbanQueued'));
    res.redirect('/admin/mod-actions');
  });
};
