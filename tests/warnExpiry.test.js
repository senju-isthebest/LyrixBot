const fs = require('fs');
const path = require('path');
const express = require('express');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const BOT = 'bot1';
const member = (id, position, extra = {}) => ({ id, roles: { highest: { position } }, bannable: true, kickable: true, moderatable: true, ...extra });
const user = (id) => ({ id, tag: `${id}#0`, send: jest.fn(async () => {}) });
function makeGuild(members, guildId = 'guildA') {
  const calls = { ban: [], kick: [], timeout: [] };
  const byId = new Map(members.map(m => [m.id, m]));
  members.forEach(m => { m.kick = async () => calls.kick.push(m.id); m.timeout = async (ms) => calls.timeout.push([m.id, ms]); });
  return { calls, guild: { id: guildId, name: 'G', ownerId: 'owner1', client: { user: { id: BOT } }, channels: { cache: new Map() },
    members: { fetch: async (id) => { if (!byId.has(id)) throw new Error('Unknown'); return byId.get(id); } },
    bans: { create: async (id) => calls.ban.push(id), fetch: async () => new Map(), remove: async () => {} } } };
}

describe('انتهاء صلاحية التحذيرات', () => {
  let db, tmpPath, mod, cfg;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); mod = require('../utils/moderation'); cfg = require('../utils/configResolver'); });
  afterEach(() => cleanupTestDb(tmpPath));

  const addAged = (guildId, userId, daysAgo, active = 1) => db.db.prepare(
    "INSERT INTO warnings (guild_id, user_id, moderator_id, reason, active, created_at) VALUES (?, ?, 'mod', 'old', ?, datetime('now','localtime', ?))"
  ).run(guildId, userId, active, `-${daysAgo} days`);

  describe('قاعدة البيانات', () => {
    beforeEach(() => { addAged('guildA', 'u1', 5); addAged('guildA', 'u1', 40); });

    test('getActiveWarningCount: 0 = الكل، N = الأحدث من N يوماً فقط', () => {
      expect(db.getActiveWarningCount('guildA', 'u1')).toBe(2);
      expect(db.getActiveWarningCount('guildA', 'u1', 0)).toBe(2);
      expect(db.getActiveWarningCount('guildA', 'u1', 30)).toBe(1);
      expect(db.getActiveWarningCount('guildA', 'u1', 3)).toBe(0);
      expect(db.getActiveWarningCount('guildA', 'u1', 365)).toBe(2);
    });
    test('getWarnings: activeOnly يحترم الانتهاء؛ السجل الكامل لا', () => {
      expect(db.getWarnings('guildA', 'u1', { activeOnly: true, expiryDays: 30 })).toHaveLength(1);
      expect(db.getWarnings('guildA', 'u1', { activeOnly: false, expiryDays: 30 })).toHaveLength(2);
      expect(db.getWarnings('guildA', 'u1')).toHaveLength(2); // الافتراضي القديم
    });
    test('التحذير غير النشط (clear) يبقى غير نشط حتى لو حديث', () => {
      addAged('guildA', 'u2', 1, 0);
      expect(db.getActiveWarningCount('guildA', 'u2', 30)).toBe(0);
    });
    test('لا تعديل بيانات: الصفوف المنتهية ما تُحذف ولا تُعدَّل', () => {
      db.getActiveWarningCount('guildA', 'u1', 30);
      expect(db.db.prepare("SELECT COUNT(*) c, SUM(active) a FROM warnings").get()).toEqual({ c: 2, a: 2 });
    });
  });

  describe('warnUser والتصعيد', () => {
    test('التحذيرات القديمة لا تدخل بالعدّاد ولا تفعّل التصعيد؛ بدون انتهاء تفعّله', async () => {
      cfg.setConfig('guildA', 'MODERATION_WARN_BAN_AT', 3);
      addAged('guildA', 'target', 60); addAged('guildA', 'target', 50);

      cfg.setConfig('guildA', 'MODERATION_WARN_EXPIRY_DAYS', 30);
      const a = makeGuild([member('mod', 10), member('target', 5)]);
      const withExpiry = await mod.warnUser(a.guild, user('target'), user('mod'), 'new');
      expect(withExpiry.count).toBe(1);
      expect(withExpiry.escalation).toBeNull();
      expect(a.calls.ban).toHaveLength(0);

      cfg.setConfig('guildA', 'MODERATION_WARN_EXPIRY_DAYS', 0);
      db.db.prepare("DELETE FROM warnings WHERE reason = 'new'").run();
      const b = makeGuild([member('mod', 10), member('target', 5)]);
      const noExpiry = await mod.warnUser(b.guild, user('target'), user('mod'), 'new');
      expect(noExpiry.count).toBe(3);
      expect(noExpiry.escalation).toMatchObject({ action: 'ban', ok: true });
    });

    test('عدالة بمرور الوقت: بعد انتهاء القديمة، تحذيرات جديدة تصل العتبة من جديد', async () => {
      cfg.setConfig('guildA', 'MODERATION_WARN_TIMEOUT_AT', 2);
      cfg.setConfig('guildA', 'MODERATION_WARN_EXPIRY_DAYS', 30);
      addAged('guildA', 'target', 90);
      const { guild, calls } = makeGuild([member('mod', 10), member('target', 5)]);
      expect((await mod.warnUser(guild, user('target'), user('mod'), 'a')).escalation).toBeNull(); // 1 فعّال
      expect((await mod.warnUser(guild, user('target'), user('mod'), 'b')).escalation).toMatchObject({ action: 'timeout' }); // 2
      expect(calls.timeout).toHaveLength(1);
    });

    test('عزل السيرفرات: انتهاء سيرفر B لا يؤثر على A', async () => {
      cfg.setConfig('guildB', 'MODERATION_WARN_EXPIRY_DAYS', 1);
      addAged('guildA', 'target', 60);
      const { guild } = makeGuild([member('mod', 10), member('target', 5)]);
      expect((await mod.warnUser(guild, user('target'), user('mod'), 'x')).count).toBe(2);
    });

    test.each([-5, 'abc', null, 0])('قيمة تالفة/صفر (%p) = لا انتهاء (الفشل الآمن: لا نمحو عقوبات بالخطأ)', async (bad) => {
      db.db.prepare("INSERT OR REPLACE INTO config_overrides (guild_id, key, value) VALUES ('guildA','MODERATION_WARN_EXPIRY_DAYS', ?)").run(JSON.stringify(bad));
      addAged('guildA', 'target', 400);
      const { guild } = makeGuild([member('mod', 10), member('target', 5)]);
      expect((await mod.warnUser(guild, user('target'), user('mod'), 'x')).count).toBe(2);
    });
  });

  describe('listWarnings', () => {
    test('يحترم الانتهاء ويتبع الإعداد لكل سيرفر', () => {
      addAged('guildA', 'u1', 5); addAged('guildA', 'u1', 40);
      const { guild } = makeGuild([]);
      expect(mod.listWarnings('guildA', 'u1')).toHaveLength(2);
      cfg.setConfig('guildA', 'MODERATION_WARN_EXPIRY_DAYS', 30);
      expect(mod.listWarnings('guildA', 'u1')).toHaveLength(1);
    });
  });

  describe('عدّاد صفحة بحث اللوحة', () => {
    async function search(q) {
      const app = express();
      let captured;
      app.use((req, res, next) => { req.guildId = 'guildA'; res.locals.t = k => k; res.render = (v, locals) => res.json(locals); next(); });
      const router = express.Router();
      const pass = (req, res, next) => next();
      require('../dashboard/routes/admin/server-backup-search')(router, { db, csrfProtection: pass, adminActionLimiter: pass, setFlash: () => {}, discordApi: {}, broadcast: () => {}, env: {}, fs, path, Types: {} });
      app.use('/', router);
      const server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
      try { return await (await fetch(`http://127.0.0.1:${server.address().port}/admin/search?q=${q}`)).json(); }
      finally { server.closeAllConnections?.(); await new Promise(r => server.close(r)); }
    }
    test('warningCount يتبع الانتهاء (بدونه لوحة التحكم تتناقض مع الأوامر)', async () => {
      const uid = '444444444444444444';
      addAged('guildA', uid, 5); addAged('guildA', uid, 40);
      expect((await search(uid)).results.byUserId.warningCount).toBe(2);
      cfg.setConfig('guildA', 'MODERATION_WARN_EXPIRY_DAYS', 30);
      expect((await search(uid)).results.byUserId.warningCount).toBe(1);
    });
  });
});

describe('مفتاح الإعداد MODERATION_WARN_EXPIRY_DAYS', () => {
  const { CONFIG_MANIFEST } = require('../utils/configManifest');
  const field = CONFIG_MANIFEST.flatMap(g => g.fields.map(f => ({ ...f, group: g.groupKey }))).find(f => f.key === 'MODERATION_WARN_EXPIRY_DAYS');
  test('مسجّل بمجموعة moderation كعدد صحيح 0-3650 والافتراضي الثابت 0', () => {
    expect(field).toMatchObject({ type: 'number', integer: true, min: 0, max: 3650, group: 'moderation' });
    expect(require('../utils/config').MODERATION_WARN_EXPIRY_DAYS).toBe(0);
  });
  test.each(['en', 'ar', 'fr'])('تسمية بملف اللغة %s', (lang) => {
    const loc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'locales', `${lang}.json`), 'utf8'));
    expect(typeof loc['admin.systemConfig.field.MODERATION_WARN_EXPIRY_DAYS']).toBe('string');
  });
});
