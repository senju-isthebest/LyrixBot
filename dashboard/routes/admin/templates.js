'use strict';

const { TEMPLATE_TABLES, buildTemplate, previewTemplate, applyTemplate } = require('../../../utils/templateSanitizer');

const TEMPLATE_CATEGORIES = [
  { key: 'welcome', labelKey: 'templates.cat.welcome', tables: ['guild_settings'] },
  { key: 'commands', labelKey: 'templates.cat.commands', tables: ['command_settings', 'command_aliases'] },
  { key: 'leveling', labelKey: 'templates.cat.leveling', tables: ['level_roles'] },
  { key: 'autoresponder', labelKey: 'templates.cat.autoresponder', tables: ['auto_responses'] },
  { key: 'panels', labelKey: 'templates.cat.panels', tables: ['panels', 'panel_buttons'] },
  { key: 'automod', labelKey: 'templates.cat.automod', tables: ['automod_custom_rules'] },
  { key: 'verification', labelKey: 'templates.cat.verification', tables: ['verification_settings'] },
  { key: 'confession', labelKey: 'templates.cat.confession', tables: ['confession_settings'] },
  { key: 'slowmode', labelKey: 'templates.cat.slowmode', tables: ['slowmode_automation'] },
  { key: 'webhooks', labelKey: 'templates.cat.webhooks', tables: ['webhook_relays'] },
  { key: 'misc', labelKey: 'templates.cat.misc', tables: ['config_overrides'] },
];

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, setFlash } = ctx;
  const { logError } = require('../../services/errorTracking');

  router.get('/admin/templates', (req, res) => {
    res.render('admin/templates', { title: res.locals.t('page.templates'), categories: TEMPLATE_CATEGORIES.map(c => ({ ...c, label: res.locals.t(c.labelKey) })) });
  });

  router.get('/admin/templates/export.json', (req, res) => {
    const guildId = req.guildId;
    const requested = String(req.query.tables || '').split(',').map((s) => s.trim()).filter(Boolean);
    const allowedTables = new Set(Object.keys(TEMPLATE_TABLES));
    const selected = requested.filter((t) => allowedTables.has(t) || t === 'panel_buttons');

    if (selected.length === 0) {
      return res.status(400).json({ error: res.locals.t('flash.templates.pickCategory') });
    }

    const rawTables = {};
    for (const table of selected) {
      try {
        rawTables[table] = db.db.prepare(`SELECT * FROM ${table} WHERE guild_id = ?`).all(guildId);
      } catch (err) {
        rawTables[table] = [];
      }
    }

    if (selected.includes('panels') && !selected.includes('panel_buttons')) {
      try {
        rawTables.panel_buttons = db.db.prepare(`
          SELECT pb.* FROM panel_buttons pb JOIN panels p ON p.id = pb.panel_id WHERE p.guild_id = ?
        `).all(guildId);
      } catch { rawTables.panel_buttons = []; }
    }

    const template = buildTemplate({ guildId, guildName: null, tables: rawTables });

    res.setHeader('Content-Disposition', `attachment; filename="lyrixbot-template-${Date.now()}.json"`);
    res.setHeader('Content-Type', 'application/json');
    res.send(JSON.stringify(template, null, 2));
  });

  router.post('/admin/templates/preview', (req, res) => {
    const rawJson = req.body.template_json || '';
    try {
      const template = JSON.parse(rawJson);
      const { summary, skippedTables } = previewTemplate(template);
      res.render('admin/templates-preview', {
        title: res.locals.t('page.templatePreview'),
        summary,
        skippedTables,
        sourceGuildName: template.sourceGuildName || null,
        rawJson,
      });
    } catch (err) {
      setFlash(req, 'error', `${res.locals.t('flash.templates.readFailed')}: ${err.message}`);
      res.redirect('/admin/templates');
    }
  });

  router.post('/admin/templates/apply', (req, res) => {
    const guildId = req.guildId;
    const rawJson = req.body.template_json || '';
    try {
      const template = JSON.parse(rawJson);
      const { inserted, skipped } = applyTemplate(db.db, guildId, template);

      const insertedTotal = Object.values(inserted).reduce((a, b) => a + b, 0);
      const skippedTotal = Object.values(skipped).reduce((a, b) => a + b, 0);
      const insertedSummary = Object.entries(inserted).map(([t, n]) => `${t}: ${n}`).join('، ') || res.locals.t('flash.templates.nothing');
      const msg = skippedTotal > 0
        ? res.locals.t('flash.templates.appliedSkipped', { rows: insertedTotal, summary: insertedSummary, skipped: skippedTotal })
        : res.locals.t('flash.templates.applied', { rows: insertedTotal, summary: insertedSummary });
      setFlash(req, insertedTotal > 0 ? 'success' : 'error', msg);
    } catch (err) {
      const errorId = logError('TemplateApply', err, { guildId });
      setFlash(req, 'error', `${res.locals.t('flash.templates.applyFailed')} [${res.locals.t('errors.500.errorId')}: ${errorId}] ${err.message}`);
    }
    res.redirect('/admin/templates');
  });
};
