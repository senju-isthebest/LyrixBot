const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('GET /admin/audit-log/export-events.:format — مسار حقيقي', () => {
  let db, tmpPath, app;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    const route = require('../dashboard/routes/admin/audit-log');
    app = await startTestApp(route, { db, setFlash: jest.fn() }, { guildId: 'guildA' });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('CSV: يصدّر أحداث هذا السيرفر فقط، بأعمدة صحيحة', async () => {
    db.logServerEvent('guildA', 'member_join', null, 'user1');
    db.logServerEvent('guildOther', 'member_join', null, 'user9');

    const res = await fetch(`${app.baseUrl}/admin/audit-log/export-events.csv`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    const text = await res.text();
    expect(text).toContain('id,event_type,actor_id,target_id,details,created_at');
    expect(text).toContain('member_join');
    expect(text).not.toContain('user9');
  });

  test('JSON: يصدّر مصفوفة JSON حقيقية صالحة', async () => {
    db.logServerEvent('guildA', 'message_delete', 'mod1', 'user1', { description: 'x' });
    const res = await fetch(`${app.baseUrl}/admin/audit-log/export-events.json`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    const data = await res.json();
    expect(Array.isArray(data)).toBe(true);
    expect(data[0].event_type).toBe('message_delete');
  });

  test('يحترم فلتر نوع الحدث', async () => {
    db.logServerEvent('guildA', 'member_join', null, 'user1');
    db.logServerEvent('guildA', 'member_leave', null, 'user1');

    const res = await fetch(`${app.baseUrl}/admin/audit-log/export-events.json?event=member_join`);
    const data = await res.json();
    expect(data).toHaveLength(1);
    expect(data[0].event_type).toBe('member_join');
  });

  test('صيغة غير مدعومة = 404', async () => {
    const res = await fetch(`${app.baseUrl}/admin/audit-log/export-events.xml`);
    expect(res.status).toBe(404);
  });
});
