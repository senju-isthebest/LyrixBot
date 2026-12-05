'use strict';

const { logError } = require('../../services/errorTracking');
const { isChannelInGuild } = require('../../services/guildChannelGuard');

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  const BUTTON_STYLE_MAP = { Primary: 1, Secondary: 2, Success: 3, Danger: 4 };
  const ACTION_TYPES = new Set(['add_role', 'remove_role', 'toggle_role', 'open_ticket', 'send_message']);
  const actionTypeLabels = t => Object.fromEntries([...ACTION_TYPES].map(k => [k, t(`panels.action.${k}`)]));

  function buildPanelDiscordPayload(panel, buttons) {
    const embed = {
      color: parseInt(panel.color || '5865F2', 16),
      title: panel.title || undefined,
      description: panel.description || undefined,
      footer: panel.footer ? { text: panel.footer } : undefined,
      image: panel.image_url ? { url: panel.image_url } : undefined,
      thumbnail: panel.thumbnail_url ? { url: panel.thumbnail_url } : undefined,
    };

    const components = [];
    if (buttons.length > 0) {
      const rows = [];
      for (let i = 0; i < buttons.length; i += 5) {
        rows.push({
          type: 1,
          components: buttons.slice(i, i + 5).map(b => ({
            type: 2,
            style: BUTTON_STYLE_MAP[b.style] || 1,
            label: b.label,
            emoji: b.emoji ? { name: b.emoji } : undefined,
            custom_id: `panelbtn_${b.id}`,
          })),
        });
      }
      components.push(...rows);
    }

    return { embeds: [embed], components };
  }

  router.get('/admin/panels', (req, res) => {
    const panels = db.getGuildPanels(req.guildId);
    res.render('admin/panels', { title: res.locals.t('page.panels'), panels });
  });

  router.post('/admin/panels/create', (req, res) => {
    const name = (req.body.name || '').trim();
    if (!name) {
      setFlash(req, 'error', res.locals.t('flash.panels.nameRequired'));
      return res.redirect('/admin/panels');
    }
    const id = db.createPanel(req.guildId, name, req.session.user?.id);
    res.redirect(`/admin/panels/${id}`);
  });

  function loadOwnedPanel(req, id) {
    const panel = db.getPanel(id);
    return (panel && panel.guild_id === req.guildId) ? panel : null;
  }

  router.get('/admin/panels/:id', (req, res) => {
    const panel = db.getPanel(parseInt(req.params.id, 10));
    if (!panel || panel.guild_id !== req.guildId) {
      setFlash(req, 'error', res.locals.t('flash.panels.notFound'));
      return res.redirect('/admin/panels');
    }
    const buttons = db.getPanelButtons(panel.id);
    res.render('admin/panel-edit', {
      title: `🧩 ${panel.name}`,
      panel, buttons, actionTypeLabels: actionTypeLabels(res.locals.t),
    });
  });

  router.post('/admin/panels/:id/update', (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!loadOwnedPanel(req, id)) {
      setFlash(req, 'error', res.locals.t('flash.panels.notFound'));
      return res.redirect('/admin/panels');
    }
    db.updatePanel(id, {
      name: (req.body.name || '').trim() || undefined,
      title: (req.body.title || '').trim(),
      description: (req.body.description || '').trim(),
      color: (req.body.color || '5865F2').replace('#', '').trim(),
      footer: (req.body.footer || '').trim(),
      image_url: (req.body.image_url || '').trim(),
      thumbnail_url: (req.body.thumbnail_url || '').trim(),
      channel_id: (req.body.channel_id || '').trim(),
    });
    setFlash(req, 'success', res.locals.t('flash.panels.saved'));
    res.redirect(`/admin/panels/${id}`);
  });

  router.post('/admin/panels/:id/buttons/add', (req, res) => {
    const panelId = parseInt(req.params.id, 10);
    if (!loadOwnedPanel(req, panelId)) {
      setFlash(req, 'error', res.locals.t('flash.panels.notFound'));
      return res.redirect('/admin/panels');
    }
    const label = (req.body.label || '').trim();
    const actionType = (req.body.action_type || '').trim();
    const actionValue = (req.body.action_value || '').trim();

    if (!label || !ACTION_TYPES.has(actionType)) {
      setFlash(req, 'error', res.locals.t('flash.panels.buttonIncomplete'));
      return res.redirect(`/admin/panels/${panelId}`);
    }
    if (['add_role', 'remove_role', 'toggle_role'].includes(actionType) && !actionValue) {
      setFlash(req, 'error', res.locals.t('flash.panels.roleRequired'));
      return res.redirect(`/admin/panels/${panelId}`);
    }

    const existingCount = db.getPanelButtons(panelId).length;
    db.addPanelButton(panelId, {
      label, emoji: (req.body.emoji || '').trim() || null,
      style: req.body.style || 'Primary',
      actionType, actionValue,
      position: existingCount,
    });
    setFlash(req, 'success', res.locals.t('flash.panels.buttonAdded'));
    res.redirect(`/admin/panels/${panelId}`);
  });

  router.post('/admin/panels/:id/buttons/:buttonId/remove', (req, res) => {
    const panelId = parseInt(req.params.id, 10);
    if (!loadOwnedPanel(req, panelId)) {
      setFlash(req, 'error', res.locals.t('flash.panels.notFound'));
      return res.redirect('/admin/panels');
    }
    db.removePanelButton(parseInt(req.params.buttonId, 10), panelId);
    setFlash(req, 'success', res.locals.t('flash.panels.buttonDeleted'));
    res.redirect(`/admin/panels/${panelId}`);
  });

  router.post('/admin/panels/:id/send', async (req, res) => {
    const panelId = parseInt(req.params.id, 10);
    const panel = loadOwnedPanel(req, panelId);
    const buttons = db.getPanelButtons(panelId);

    if (!panel || !panel.channel_id) {
      setFlash(req, 'error', res.locals.t(panel ? 'flash.panels.pickChannel' : 'flash.panels.notFound'));
      return res.redirect(panel ? `/admin/panels/${panelId}` : '/admin/panels');
    }

    const payload = buildPanelDiscordPayload(panel, buttons);

    try {
      if (!(await isChannelInGuild(discordApi, req.guildId, panel.channel_id))) {
        setFlash(req, 'error', res.locals.t('flash.panels.channelNotInGuild'));
        return res.redirect(`/admin/panels/${panelId}`);
      }
      if (panel.message_id) {
        await discordApi.editChannelMessage(panel.channel_id, panel.message_id, payload);
        setFlash(req, 'success', res.locals.t('flash.panels.updatedOnDiscord'));
      } else {
        const msg = await discordApi.sendChannelMessage(panel.channel_id, payload);
        db.updatePanel(panelId, { message_id: msg.id });
        setFlash(req, 'success', res.locals.t('flash.panels.sent'));
      }
    } catch (err) {
      const errorId = logError('PanelSend', err, { guildId: req.guildId, panelId });
      setFlash(req, 'error', `${res.locals.t('flash.panels.sendFailed')} [${res.locals.t('errors.500.errorId')}: ${errorId}]`);
    }
    res.redirect(`/admin/panels/${panelId}`);
  });

  router.post('/admin/panels/:id/delete', (req, res) => {
    db.deletePanel(parseInt(req.params.id, 10), req.guildId);
    setFlash(req, 'success', res.locals.t('flash.panels.deleted'));
    res.redirect('/admin/panels');
  });

};
