const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('GET /admin/analytics/export/:dataset.csv — مسار حقيقي', () => {
  let db, tmpPath, app;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    const route = require('../dashboard/routes/admin/cases-analytics');
    app = await startTestApp(route, { db }, { guildId: 'guildA' });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('مجموعة بيانات غير معروفة = 404 واضح', async () => {
    const res = await fetch(`${app.baseUrl}/admin/analytics/export/not-a-real-dataset.csv`);
    expect(res.status).toBe(404);
  });

  test('mod-actions-by-type: يصدّر CSV حقيقي يعكس بيانات هذا السيرفر فقط', async () => {
    db.createModCase('guildA', 'warn', 'user1', 'mod1', 'x');
    db.createModCase('guildA', 'warn', 'user2', 'mod1', 'x');
    db.createModCase('guildA', 'ban', 'user3', 'mod1', 'x');
    db.createModCase('guildOther', 'kick', 'user9', 'mod9', 'x');

    const res = await fetch(`${app.baseUrl}/admin/analytics/export/mod-actions-by-type.csv`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toContain('mod-actions-by-type.csv');

    const text = await res.text();
    expect(text).toContain('action_type,count');
    expect(text).toContain('warn,2');
    expect(text).toContain('ban,1');
    expect(text).not.toContain('kick'); // سيرفر آخر
  });

  test('points-distribution: يصدّر CSV بفئات النقاط الصحيحة', async () => {
    db.addPoints('user1', 'guildA', 50, 'test');
    db.addPoints('user2', 'guildA', 5000, 'test');

    const res = await fetch(`${app.baseUrl}/admin/analytics/export/points-distribution.csv`);
    const text = await res.text();
    expect(text).toContain('1-99,1');
    expect(text).toContain('5000+,1');
  });

  test('tickets-by-department: يصدّر CSV بأسماء الأقسام الحقيقية', async () => {
    const deptId = db.db.prepare(`INSERT INTO ticket_departments (guild_id, name) VALUES (?, ?)`).run('guildA', 'المبيعات').lastInsertRowid;
    const t1 = db.createTicket('guildA', 'chan1', 'user1', null);
    db.setTicketDepartment(t1, deptId);

    const res = await fetch(`${app.baseUrl}/admin/analytics/export/tickets-by-department.csv`);
    const text = await res.text();
    expect(text).toContain('المبيعات,1');
  });

  test('daily-activity: يحترم فلتر النطاق الزمني (days=7)', async () => {
    db.recordMessage('user1', 'guildA', 999999);
    db.db.prepare(`INSERT INTO daily_activity (guild_id, date, message_count) VALUES (?, ?, ?)`).run('guildA', '2020-01-01', 99);

    const res = await fetch(`${app.baseUrl}/admin/analytics/export/daily-activity.csv?days=7`);
    const text = await res.text();
    expect(text).not.toContain('2020-01-01'); // خارج نطاق 7 أيام
  });

  test('السيرفر الحالي فقط يظهر بأي تصدير — لا تسريب بين السيرفرات', async () => {
    db.addPoints('userOther', 'guildOther', 500, 'test');
    const res = await fetch(`${app.baseUrl}/admin/analytics/export/points-distribution.csv`);
    const text = await res.text();
    expect(text).not.toMatch(/500-999,[1-9]/);
  });

  test('قيمة تحتوي فاصلة تُهرَّب صح بصيغة CSV (اقتباس مزدوج)', async () => {
    db.db.prepare(`INSERT INTO ticket_departments (guild_id, name) VALUES (?, ?)`).run('guildA', 'دعم, فني');
    const deptRow = db.db.prepare(`SELECT id FROM ticket_departments WHERE name = ?`).get('دعم, فني');
    const t1 = db.createTicket('guildA', 'chan1', 'user1', null);
    db.setTicketDepartment(t1, deptRow.id);

    const res = await fetch(`${app.baseUrl}/admin/analytics/export/tickets-by-department.csv`);
    const text = await res.text();
    expect(text).toContain('"دعم, فني",1');
  });
});
