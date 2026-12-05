const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('GET /admin/command-usage/export.csv — مسار حقيقي', () => {
  let db, tmpPath, app;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    const route = require('../dashboard/routes/admin/command-usage');
    app = await startTestApp(route, { db }, { guildId: 'guildA' });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('يصدّر CSV حقيقي بأعمدة صحيحة، لبيانات هذا السيرفر فقط', async () => {
    db.recordCommandUsage('guildA', 'ping', 'u1', true, null, 100);
    db.recordCommandUsage('guildA', 'ping', 'u2', false, 'timeout', 5000);
    db.recordCommandUsage('guildOther', 'ping', 'u9', true, null, 50);

    const res = await fetch(`${app.baseUrl}/admin/command-usage/export.csv`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');

    const text = await res.text();
    expect(text).toContain('command,uses,errors,error_rate_percent,avg_latency_ms');
    expect(text).toContain('ping,2,1,50,2550');
  });

  test('يحترم فلتر النطاق الزمني', async () => {
    db.db.prepare(`
      INSERT INTO command_usage_log (guild_id, command_name, user_id, success, latency_ms, created_at)
      VALUES ('guildA', 'oldcmd', 'u1', 1, 10, datetime('now', '-100 days'))
    `).run();
    db.recordCommandUsage('guildA', 'newcmd', 'u1', true, null, 10);

    const res = await fetch(`${app.baseUrl}/admin/command-usage/export.csv?days=7`);
    const text = await res.text();
    expect(text).not.toContain('oldcmd');
    expect(text).toContain('newcmd');
  });
});
