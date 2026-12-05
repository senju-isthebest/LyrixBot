'use strict';

const { toCsv } = require('../../../utils/csv');

const { logError } = require('../../services/errorTracking');
const { botT } = require('../../../utils/botI18n');
const statusLabel = (guildId, status) => botT(guildId, `sugg.status.${status}.label`);

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  router.get('/admin/suggestions', (req, res) => {
    const statusFilter = ['pending', 'considering', 'approved', 'denied', 'implemented'].includes(req.query.status) ? req.query.status : null;
    const suggestions = statusFilter
      ? db.getSuggestionsByStatus(req.guildId, statusFilter, 100)
      : db.getRecentSuggestions(req.guildId, 100);

    const withCounts = suggestions.map(s => ({ ...s, counts: db.getSuggestionVoteCounts(s.id) }));

    res.render('admin/suggestions', {
      title: res.locals.t('nav.suggestions'),
      suggestions: withCounts,
      statusFilter,
    });
  });

    const STATUS_COLORS = {
    pending: 0x5865F2, considering: 0xFF8C00, approved: 0x57F287, denied: 0xED4245, implemented: 0x57F287,
  };

  router.post('/admin/suggestions/:id/status', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const status = (req.body.status || '').trim();
    const reason = (req.body.reason || '').trim() || null;
    const VALID = ['considering', 'approved', 'denied', 'implemented'];

    if (!VALID.includes(status)) {
      setFlash(req, 'error', res.locals.t('flash.engagement.invalidStatus'));
      return res.redirect('/admin/suggestions');
    }

    const suggestion = db.getSuggestion(id, req.guildId);
    const reviewerLabel = req.session.user?.username ? `${botT(req.guildId, 'tkq.dashboardLabel')} (${req.session.user.username})` : botT(req.guildId, 'tkq.dashboardLabel');
    const changed = suggestion && db.setSuggestionStatus(id, status, req.session.user?.id || 'dashboard', reason, ['pending', 'considering'], req.guildId);

    if (changed && suggestion) {
      const counts = db.getSuggestionVoteCounts(id);
      if (suggestion.channel_id && suggestion.message_id) {
        const embed = {
          color: STATUS_COLORS[status],
          title: botT(req.guildId, 'sugg.title', { id }),
          description: suggestion.content,
          fields: [
            { name: botT(req.guildId, 'sugg.fFor'), value: `${counts.up}`, inline: true },
            { name: botT(req.guildId, 'sugg.fAgainst'), value: `${counts.down}`, inline: true },
            { name: botT(req.guildId, 'sugg.fStatus'), value: statusLabel(req.guildId, status), inline: true },
            { name: botT(req.guildId, 'sugg.fBy'), value: reviewerLabel },
            ...(reason ? [{ name: botT(req.guildId, 'sugg.fReason'), value: reason }] : []),
          ],
          timestamp: new Date().toISOString(),
        };
        const disableButtons = ['approved', 'denied', 'implemented'].includes(status);
        discordApi.editChannelMessage(suggestion.channel_id, suggestion.message_id, {
          embeds: [embed],
          components: disableButtons ? [] : undefined,
        }).catch(err => { logError('SuggestionMessageEdit', err, { guildId: req.guildId, suggestionId: suggestion.id }); });
      }
      discordApi.sendDM(suggestion.user_id, {
        embeds: [{
          color: STATUS_COLORS[status],
          title: botT(req.guildId, 'sugg.dmUpdateTitle', { status: statusLabel(req.guildId, status) }),
          description: suggestion.content,
          fields: reason ? [{ name: botT(req.guildId, 'sugg.fReason'), value: reason }] : [],
        }],
      }).catch(() => {});
    }

    setFlash(req, changed ? 'success' : 'error', res.locals.t(changed ? 'flash.engagement.statusUpdated' : 'flash.engagement.statusUpdateFailed'));
    res.redirect('/admin/suggestions');
  });

  router.post('/admin/suggestions/:id/remove', (req, res) => {
    const removed = db.deleteSuggestion(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, removed ? 'success' : 'error', res.locals.t(removed ? 'flash.engagement.suggestionDeleted' : 'flash.engagement.suggestionNotFound'));
    res.redirect('/admin/suggestions');
  });

  const sqliteMs = (text) => new Date(String(text).replace(' ', 'T')).getTime();

  router.get('/admin/tickets', (req, res) => {
    const { getConfig } = require('../../../utils/configResolver');
    const priorityFilter = db.TICKET_PRIORITIES.includes(req.query.priority) ? req.query.priority : null;
    const slaMinutes = Math.max(0, Math.floor(Number(getConfig(req.guildId, 'TICKET_SLA_FIRST_RESPONSE_MINUTES'))) || 0);
    const stats = db.getTicketStats(req.guildId);
    const metrics = db.getTicketMetrics(req.guildId, 30, slaMinutes);
    const tickets = db.getRecentTickets(req.guildId, 50, { priority: priorityFilter }).map((tk) => {
      const start = sqliteMs(tk.reopened_at || tk.created_at);
      const firstResponseMinutes = tk.first_response_at ? Math.max(0, (sqliteMs(tk.first_response_at) - start) / 60000) : null;
      const waitingMinutes = !tk.first_response_at && tk.status !== 'closed' ? Math.max(0, (Date.now() - start) / 60000) : null;
      const slaBreached = slaMinutes > 0 && ((firstResponseMinutes !== null && firstResponseMinutes > slaMinutes) || (waitingMinutes !== null && waitingMinutes > slaMinutes));
      return { ...tk, firstResponseMinutes, waitingMinutes, slaBreached };
    });
    const reopenEnabled = Math.floor(Number(getConfig(req.guildId, 'TICKET_REOPEN_DAYS'))) > 0;
    const latestRequests = db.getLatestTicketActionRequests(req.guildId, tickets.map((tk) => tk.id));
    res.render('admin/tickets', {
      title: res.locals.t('nav.tickets'), stats, tickets, metrics, priorities: db.TICKET_PRIORITIES, priorityFilter, slaMinutes, reopenEnabled, latestRequests,
    });
  });

  router.get('/admin/tickets/ratings', (req, res) => {
    res.render('admin/ticket-ratings', {
      title: res.locals.t('admin.ticketRatings.title'),
      summary: db.getAverageTicketRating(req.guildId),
      distribution: db.getTicketRatingDistribution(req.guildId),
      surveys: db.getGuildTicketSurveys(req.guildId, 100),
    });
  });

  router.get('/admin/tickets/export.csv', (req, res) => {
    const priority = db.TICKET_PRIORITIES.includes(req.query.priority) ? req.query.priority : null;
    const rows = db.getTicketsForExport(req.guildId, { priority });
    const csv = toCsv(
      ['id', 'user_id', 'subject', 'status', 'priority', 'claimed_by', 'closed_by', 'created_at', 'closed_at', 'first_response_at', 'reopen_count'],
      rows.map((r) => [r.id, r.user_id, r.subject, r.status, r.priority, r.claimed_by, r.closed_by, r.created_at, r.closed_at, r.first_response_at, r.reopen_count])
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="tickets-${req.guildId}-${Date.now()}.csv"`);
    res.send(`\uFEFF${csv}\n`); // BOM حتى إكسل يفتح العربي صح
  });

  router.post('/admin/tickets/:id/priority', (req, res) => {
    const t = res.locals.t;
    const back = (type, key) => { setFlash(req, type, t(key)); return res.redirect('/admin/tickets'); };
    const ticket = db.getTicketById(parseInt(req.params.id, 10));
    if (!ticket || ticket.guild_id !== req.guildId) return back('error', 'admin.tickets.flash.notFound');
    const priority = String(req.body.priority || '');
    if (!db.TICKET_PRIORITIES.includes(priority)) return back('error', 'admin.tickets.flash.invalidPriority');
    if (!db.setTicketPriority(ticket.id, req.guildId, priority)) return back('error', 'admin.tickets.flash.closed');
    return back('success', 'admin.tickets.flash.priorityUpdated');
  });

  router.post('/admin/tickets/:id/reopen', (req, res) => {
    const { getConfig } = require('../../../utils/configResolver');
    const t = res.locals.t;
    const back = (type, key) => { setFlash(req, type, t(key)); return res.redirect('/admin/tickets'); };
    const ticket = db.getTicketById(parseInt(req.params.id, 10));
    if (!ticket || ticket.guild_id !== req.guildId) return back('error', 'admin.tickets.flash.notFound');
    if (!(Math.floor(Number(getConfig(req.guildId, 'TICKET_REOPEN_DAYS'))) > 0)) return back('error', 'admin.tickets.flash.reopenDisabled');
    if (ticket.status !== 'closed') return back('error', 'admin.tickets.flash.notClosed');
    const created = db.createTicketActionRequest({ guildId: req.guildId, actorId: req.session.user.id, ticketId: ticket.id, action: 'reopen' });
    if (created.full) return back('error', 'admin.tickets.flash.reopenFull');
    if (created.duplicate) return back('error', 'admin.tickets.flash.reopenDuplicate');
    return back('success', 'admin.tickets.flash.reopenQueued');
  });

  router.get('/admin/giveaways', (req, res) => {
    const giveaways = db.getRecentGiveaways(req.guildId, 30).map(g => ({
      ...g, entryCount: db.getGiveawayEntryCount(g.id),
    }));
    res.render('admin/giveaways', { title: res.locals.t('nav.giveaways'), giveaways });
  });

  router.get('/admin/starboard', (req, res) => {
    const posts = db.getTopStarboardPosts(req.guildId, 30);
    res.render('admin/starboard', { title: res.locals.t('nav.starboard'), posts });
  });

  router.get('/admin/autoresponders', (req, res) => {
    const responses = db.getAutoResponses(req.guildId);
    res.render('admin/autoresponders', { title: res.locals.t('nav.autoresponders'), responses });
  });

  router.post('/admin/autoresponders/add', (req, res) => {
    const trigger = (req.body.trigger || '').trim().slice(0, 100);
    const response = (req.body.response || '').trim().slice(0, 1500);
    const matchType = req.body.match_type === 'exact' ? 'exact' : 'contains';

    if (!trigger || !response) {
      setFlash(req, 'error', res.locals.t('flash.engagement.autoresponderRequired'));
      return res.redirect('/admin/autoresponders');
    }

    db.addAutoResponse(req.guildId, trigger, response, matchType, req.session.user.id);
    refreshAutoResponseCache(req.guildId);
    setFlash(req, 'success', res.locals.t('flash.engagement.autoresponderAdded'));
    res.redirect('/admin/autoresponders');
  });

  router.post('/admin/autoresponders/:id/remove', (req, res) => {
    const removed = db.removeAutoResponse(parseInt(req.params.id, 10), req.guildId);
    refreshAutoResponseCache(req.guildId);
    setFlash(req, removed ? 'success' : 'error', res.locals.t(removed ? 'flash.common.deleted' : 'flash.common.replyNotFound'));
    res.redirect('/admin/autoresponders');
  });

};
