const express = require('express');
const session = require('express-session');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { TIER } = require('../dashboard/services/rbac');

function listen(app) {
  return new Promise(r => { const s = app.listen(0, () => r({ server: s, base: `http://127.0.0.1:${s.address().port}` })); });
}

const exploit = {
  kind: 'lyrixbot-guild-template', version: 1,
  tables: {
    config_overrides: [
      { guild_id: 'whatever', key: 'SUPER_ADMIN_ROLE_IDS', value: '["x"]' },
      { guild_id: 'whatever', key: 'DATA_RETENTION_DAYS', value: '0.001' },
      { guild_id: 'whatever', key: 'GLOBAL_RATE_LIMIT_MAX', value: '-5' },
      { guild_id: 'whatever', key: 'TICKET_CLAIM_POINTS', value: '7' },
      { guild_id: 'whatever', key: 'NOT_A_REAL_MANIFEST_KEY', value: '"junk"' },
    ],
  },
};

describe('Templates لا تتجاوز بوابة المشرف الأعلى ولا تحقق system-config', () => {
  let db, cfg, tmpPath, s;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); cfg = require('../utils/configResolver'); });
  afterEach(async () => { if (s) await new Promise(r => s.server.close(r)); s = null; cleanupTestDb(tmpPath); });

  async function build(memberRoles) {
    const app = express();
    app.use(session({ secret: 'x', resave: false, saveUninitialized: true }));
    app.use((req, res, next) => {
      req.session.user = { id: 'u1', username: 'tester' };
      req.session.csrfToken = 'tok';
      req.session.tierCache = { at: Date.now(), guildId: 'guildA', data: { tier: TIER.ADMIN, member: { roles: memberRoles }, isAdmin: true, isStaff: true } };
      req.guildId = 'guildA';
      res.locals.t = k => k;
      res.render = view => res.send(`render:${view}`);
      next();
    });
    app.use('/', require('../dashboard/routes/admin'));
    return listen(app);
  }

  const post = (base, path, body) => fetch(`${base}${path}`, {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: 'tok', ...body }).toString(),
  });

  test('أدمن عادي (فيه مشرف أعلى معرّف): كل مسارات /admin/templates = 403 وما يتغير أي إعداد', async () => {
    cfg.setConfig('guildA', 'SUPER_ADMIN_ROLE_IDS', ['superRole']);
    s = await build(['someRole']);
    expect((await fetch(`${s.base}/admin/templates`)).status).toBe(403);
    expect((await fetch(`${s.base}/admin/templates/export.json?tables=guild_settings`)).status).toBe(403);
    expect((await post(s.base, '/admin/templates/preview', { template_json: JSON.stringify(exploit) })).status).toBe(403);
    expect((await post(s.base, '/admin/templates/apply', { template_json: JSON.stringify(exploit) })).status).toBe(403);
    expect(cfg.getConfig('guildA', 'SUPER_ADMIN_ROLE_IDS')).toEqual(['superRole']);
    expect(cfg.getConfig('guildA', 'DATA_RETENTION_DAYS')).not.toBe(0.001);
  });

  test('مشرف أعلى فعلي: يطبّق القالب، لكن فقط مفاتيح صالحة بقيم صالحة', async () => {
    cfg.setConfig('guildA', 'SUPER_ADMIN_ROLE_IDS', ['superRole']);
    s = await build(['superRole']);
    const res = await post(s.base, '/admin/templates/apply', { template_json: JSON.stringify(exploit) });
    expect(res.status).toBe(302);
    expect(cfg.getConfig('guildA', 'TICKET_CLAIM_POINTS')).toBe(7);
    const staticCfg = require('../utils/config');
    expect(cfg.getConfig('guildA', 'DATA_RETENTION_DAYS')).toBe(staticCfg.DATA_RETENTION_DAYS);
    expect(cfg.getConfig('guildA', 'GLOBAL_RATE_LIMIT_MAX')).toBe(staticCfg.GLOBAL_RATE_LIMIT_MAX);
    expect(db.db.prepare("SELECT 1 FROM config_overrides WHERE guild_id='guildA' AND key='NOT_A_REAL_MANIFEST_KEY'").get()).toBeUndefined();
    expect(cfg.getConfig('guildA', 'SUPER_ADMIN_ROLE_IDS')).toEqual(['superRole']);
  });

  test('لا مشرف أعلى معرّف: السلوك القديم محفوظ (أي أدمن يدخل القوالب)', async () => {
    s = await build([]);
    const res = await fetch(`${s.base}/admin/templates`);
    expect(res.status).toBe(200);
  });

  test('applyTemplate مباشرة: حقول الأنواع (boolean/number/text) تُتحقق بنفس محقق system-config', () => {
    const { applyTemplate } = require('../utils/templateSanitizer');
    const tpl = { tables: { config_overrides: [
      { guild_id: 'x', key: 'GLOBAL_RATE_LIMIT_ENABLED', value: '"yes"' },   // boolean لازم true/false فعلي
      { guild_id: 'x', key: 'TICKET_CLAIM_POINTS', value: '1.5' },            // integer لازم صحيح
      { guild_id: 'x', key: 'TICKET_CLAIM_POINTS_ON_CLOSE', value: 'true' },  // صالح
      { guild_id: 'x', key: 'PROBOT_BOT_ID', value: '"123456789012345678"' }, // text صالح
      { guild_id: 'x', key: 'TICKET_CLAIM_POINTS', value: 'not json' },
    ] } };
    expect(() => applyTemplate(db.db, 'guildA', tpl)).not.toThrow();
    expect(cfg.getConfig('guildA', 'TICKET_CLAIM_POINTS_ON_CLOSE')).toBe(true);
    expect(cfg.getConfig('guildA', 'PROBOT_BOT_ID')).toBe('123456789012345678');
    const stored = k => db.db.prepare("SELECT value FROM config_overrides WHERE guild_id='guildA' AND key=?").get(k);
    expect(stored('GLOBAL_RATE_LIMIT_ENABLED')).toBeUndefined();
    expect(stored('TICKET_CLAIM_POINTS')).toBeUndefined();
  });
});
