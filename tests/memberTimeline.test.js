const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

const U = '300000000000000001';
const OTHER = '300000000000000002';

describe('member timeline', () => {
  let db, tmpPath, app, tl;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    tl = require('../utils/memberTimeline');
    app = await startTestApp(require('../dashboard/routes/admin/cases-analytics'), { db, setFlash: jest.fn() }, { guildId: 'guildA', views: true });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });

  const seed = (guild, user, tag = '') => {
    const d = db.db;
    d.prepare("INSERT INTO mod_cases (case_number, guild_id, action_type, user_id, moderator_id, reason) VALUES (?,?,?,?,?,?)").run(1, guild, 'warn', user, 'mod1', `spam${tag}`);
    d.prepare('INSERT INTO staff_notes (guild_id, user_id, author_id, content) VALUES (?,?,?,?)').run(guild, user, 'mod1', `note${tag}`);
    d.prepare('INSERT INTO ban_appeals (guild_id, user_id, reason) VALUES (?,?,?)').run(guild, user, `appeal${tag}`);
    d.prepare('INSERT INTO watchlist (guild_id, user_id, reason, added_by) VALUES (?,?,?,?)').run(guild, user, `watch${tag}`, 'mod1');
    d.prepare("INSERT INTO server_audit_log (guild_id, event_type, actor_id, target_id, details) VALUES (?,?,?,?,?)").run(guild, 'member_join', null, user, '{}');
  };

  test('يجمع المصادر الخمسة للسيرفر الحالي مرتبة زمنياً', () => {
    seed('guildA', U);
    const r = tl.getMemberTimeline('guildA', U);
    expect(Object.keys(r.counts).sort()).toEqual(['appeal', 'case:warn', 'member_join', 'note', 'watchlist']);
    expect(r.events).toHaveLength(5);
  });

  test('عزل السيرفرات: بيانات guildB لنفس العضو لا تظهر بـ guildA أبداً', () => {
    seed('guildA', U, '-A');
    seed('guildB', U, '-B-SECRET');
    const texts = tl.getMemberTimeline('guildA', U).events.map(e => e.text).join('|');
    expect(texts).toContain('-A');
    expect(texts).not.toContain('SECRET');
  });

  test('معرّف غير صالح (SQL/نص) يرجع فارغاً ولا يستعلم', () => {
    seed('guildA', U);
    expect(tl.getMemberTimeline('guildA', "1' OR '1'='1").events).toEqual([]);
    expect(tl.getMemberTimeline('guildA', '123').events).toEqual([]);
  });

  test('HTTP: صفحة صالحة ترندر الأحداث؛ XSS في السبب يُهرَّب', async () => {
    db.db.prepare("INSERT INTO mod_cases (case_number, guild_id, action_type, user_id, moderator_id, reason) VALUES (?,?,?,?,?,?)").run(7, 'guildA', 'ban', U, 'mod1', '<img src=x onerror=alert(1)>');
    const html = await (await fetch(`${app.baseUrl}/admin/member-timeline?user=${U}`)).text();
    expect(html).toContain('#7');
    expect(html).not.toContain('<img src=x onerror');
    expect(html).toContain('&lt;img');
  });

  test('HTTP: معرّف غير صالح يعرض رسالة خطأ بلا استعلام؛ بلا معرّف يعرض النموذج فقط', async () => {
    const bad = await (await fetch(`${app.baseUrl}/admin/member-timeline?user=abc`)).text();
    expect(bad).toContain('Enter a valid Discord user ID');
    const none = await (await fetch(`${app.baseUrl}/admin/member-timeline`)).text();
    expect(none).not.toContain('Enter a valid Discord user ID');
  });

  test('HTTP: عضو بلا سجلات ⇒ حالة فارغة', async () => {
    const html = await (await fetch(`${app.baseUrl}/admin/member-timeline?user=${OTHER}`)).text();
    expect(html).toContain('Nothing recorded');
  });
});
