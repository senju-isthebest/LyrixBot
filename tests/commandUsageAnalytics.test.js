const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('utils/database — تحليلات استخدام الأوامر', () => {
  let db, tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('يحسب عدد الاستخدامات ونسبة الأخطاء ومتوسط زمن الاستجابة بشكل صحيح', () => {
    db.recordCommandUsage('guildA', 'ping', 'user1', true, null, 100);
    db.recordCommandUsage('guildA', 'ping', 'user2', true, null, 200);
    db.recordCommandUsage('guildA', 'ping', 'user3', false, 'timeout', 5000);

    const stats = db.getCommandUsageStats('guildA', 30);
    const pingStats = stats.find((s) => s.command_name === 'ping');
    expect(pingStats.uses).toBe(3);
    expect(pingStats.errors).toBe(1);
    expect(pingStats.errorRate).toBeCloseTo(33.3, 0);
    expect(pingStats.avgLatencyMs).toBe(Math.round((100 + 200 + 5000) / 3));
  });

  test('مرتّبة تنازلياً حسب عدد الاستخدامات', () => {
    db.recordCommandUsage('guildA', 'rare', 'u1', true, null, 10);
    for (let i = 0; i < 5; i++) db.recordCommandUsage('guildA', 'popular', `u${i}`, true, null, 10);

    const stats = db.getCommandUsageStats('guildA', 30);
    expect(stats[0].command_name).toBe('popular');
  });

  test('يستثني استخدامات أقدم من النطاق الزمني المطلوب', () => {
    db.db.prepare(`
      INSERT INTO command_usage_log (guild_id, command_name, user_id, success, latency_ms, created_at)
      VALUES (?, 'oldcmd', 'u1', 1, 10, datetime('now', '-100 days'))
    `).run('guildA');
    db.recordCommandUsage('guildA', 'newcmd', 'u1', true, null, 10);

    const stats = db.getCommandUsageStats('guildA', 30);
    expect(stats.find((s) => s.command_name === 'oldcmd')).toBeUndefined();
    expect(stats.find((s) => s.command_name === 'newcmd')).toBeTruthy();
  });

  test('سيرفر آخر لا يظهر بإحصائيات هذا السيرفر', () => {
    db.recordCommandUsage('guildA', 'cmd1', 'u1', true, null, 10);
    db.recordCommandUsage('guildOther', 'cmd1', 'u2', true, null, 10);
    const statsA = db.getCommandUsageStats('guildA', 30);
    expect(statsA.find((s) => s.command_name === 'cmd1').uses).toBe(1);
  });

  test('getRecentCommandErrors يرجع فقط الفاشلة، بترتيب الأحدث أولاً', () => {
    db.recordCommandUsage('guildA', 'cmd1', 'u1', true, null, 10);
    db.recordCommandUsage('guildA', 'cmd2', 'u2', false, 'خطأ أول', 10);
    db.recordCommandUsage('guildA', 'cmd3', 'u3', false, 'خطأ ثاني', 10);

    const errors = db.getRecentCommandErrors('guildA', 10);
    expect(errors).toHaveLength(2);
    expect(errors[0].error_message).toBe('خطأ ثاني'); // الأحدث أولاً
  });

  test('استخدام بدون guild_id (أمر بالخاص) يُسجَّل بأمان بـ guild_id = NULL', () => {
    expect(() => db.recordCommandUsage(null, 'dmcmd', 'u1', true, null, 10)).not.toThrow();
    const stats = db.getCommandUsageStats('guildA', 30); // ما يظهر بأي سيرفر محدد
    expect(stats.find((s) => s.command_name === 'dmcmd')).toBeUndefined();
  });
});
