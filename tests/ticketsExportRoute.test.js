const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('GET /admin/tickets/export.csv', () => {
  let db, tmpPath, app;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    app = await startTestApp(require('../dashboard/routes/admin/engagement'), { db, setFlash: jest.fn() }, { guildId: 'guildA' });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });

  test('يصدّر تذاكر هذا السيرفر فقط بالأعمدة المتوقعة', async () => {
    const raw = require('better-sqlite3')(tmpPath);
    const ins = raw.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, subject, priority) VALUES (?,?,?,?,?)");
    ins.run('guildA', 'ca1', 'userA1', 'مشكلة دخول', 'high');
    ins.run('guildB', 'cb1', 'userB9', 'secret-other-guild', 'normal');
    raw.close();

    const res = await fetch(`${app.baseUrl}/admin/tickets/export.csv`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toContain('attachment');
    const text = await res.text();
    expect(text).toContain('id,user_id,subject,status,priority,claimed_by,closed_by,created_at,closed_at,first_response_at,reopen_count');
    expect(text).toContain('userA1');
    expect(text).toContain('مشكلة دخول');
    expect(text).not.toContain('userB9');
    expect(text).not.toContain('secret-other-guild');
  });

  test('فلتر الأولوية يعمل، وقيمة غير صالحة تُتجاهل (لا SQL ولا خطأ)', async () => {
    const raw = require('better-sqlite3')(tmpPath);
    const ins = raw.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, subject, priority) VALUES (?,?,?,?,?)");
    ins.run('guildA', 'c1', 'uHigh', 's1', 'high');
    ins.run('guildA', 'c2', 'uLow', 's2', 'low');
    ins.run('guildB', 'c3', 'uOtherGuildHigh', 's3', 'high');
    raw.close();

    const high = await (await fetch(`${app.baseUrl}/admin/tickets/export.csv?priority=high`)).text();
    expect(high).toContain('uHigh');
    expect(high).not.toContain('uLow');
    expect(high).not.toContain('uOtherGuildHigh');

    const bad = await fetch(`${app.baseUrl}/admin/tickets/export.csv?priority=${encodeURIComponent("x' OR 1=1 --")}`);
    expect(bad.status).toBe(200);
    const badText = await bad.text();
    expect(badText).toContain('uHigh');
    expect(badText).toContain('uLow');
  });

  test('موضوع تذكرة يبدأ بـ = لا يصير صيغة', async () => {
    const raw = require('better-sqlite3')(tmpPath);
    raw.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, subject) VALUES (?,?,?,?)").run('guildA', 'c1', 'u1', '=HYPERLINK("http://evil.example","x")');
    raw.close();
    const text = await (await fetch(`${app.baseUrl}/admin/tickets/export.csv`)).text();
    expect(text).toContain("'=HYPERLINK");
    expect(text).not.toMatch(/(^|\n|,)"?=HYPERLINK/);
  });

  test('الحد الأقصى 5000 صف (استعلام محدود)', () => {
    const raw = require('better-sqlite3')(tmpPath);
    const ins = raw.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, subject) VALUES ('guildA', ?, 'u', 's')");
    raw.transaction(() => { for (let i = 0; i < 5105; i++) ins.run('c' + i); })();
    raw.close();
    expect(db.getTicketsForExport('guildA').length).toBe(5000);
    expect(db.getTicketsForExport('guildA', { limit: 10 }).length).toBe(10);
    expect(db.getTicketsForExport('guildA', { limit: 10 ** 9 }).length).toBe(5000);
  });
});
