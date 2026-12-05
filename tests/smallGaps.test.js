if (process.platform !== 'win32') process.env.TZ = 'Asia/Amman';
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('/admin/commands: عمود الاستخدام', () => {
  let db, tmpPath, app;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    app = await startTestApp(require('../dashboard/routes/admin/overview'), { db, setFlash: jest.fn(), discordApi: {}, fs: require('fs'), path: require('path') }, { guildId: 'guildA', views: true });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });

  test('يعرض استخدام هذا السيرفر فقط (لا تسريب من سيرفر آخر)', async () => {
    for (let i = 0; i < 3; i++) db.recordCommandUsage('guildA', 'points', 'u' + i, i !== 2, i === 2 ? 'boom' : null, 100);
    for (let i = 0; i < 7; i++) db.recordCommandUsage('guildB', 'points', 'u', true, null, 5);
    const html = await (await fetch(app.baseUrl + '/admin/commands')).text();
    const row = html.match(/<tr data-cmd="points"[\s\S]*?<\/tr>/)[0];
    expect(row).toContain('data-usage="3"');
    expect(row).not.toContain('data-usage="10"');
    expect(row).toMatch(/1 [^<]*errors|1 .*أخطاء|1 .*erreurs|admin\.commands\.errorsLabel/);
  });

  test('أمر بلا استخدام يعرض 0 دون خطأ', async () => {
    const html = await (await fetch(app.baseUrl + '/admin/commands')).text();
    expect(html).toContain('data-usage="0"');
  });
});

const AMMAN_LOCAL = new Date('2026-10-10T21:30:00Z').getTimezoneOffset() === -180;
(AMMAN_LOCAL ? describe : describe.skip)('daily_activity: التاريخ المحلي', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'queueMicrotask'] }); });
  afterEach(() => { jest.useRealTimers(); cleanupTestDb(tmpPath); });

  test('نشاط 00:30 بتوقيت عمّان يُسجَّل لليوم المحلي لا لليوم UTC السابق', () => {
    jest.setSystemTime(new Date('2026-10-10T21:30:00Z')); // = 2026-10-11 00:30 +03:00
    db.bumpDailyActivity('gA', 'message');
    db.bumpDailyActivity('gA', 'voice', 5);
    const rows = db.db.prepare('SELECT * FROM daily_activity WHERE guild_id = ?').all('gA');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ date: '2026-10-11', message_count: 1, voice_minutes: 5 });
  });

  test('getDailyActivity يقرأ بنفس المنطق المحلي', () => {
    jest.setSystemTime(new Date('2026-10-10T21:30:00Z'));
    db.bumpDailyActivity('gA', 'message');
    expect(db.getDailyActivity('gA', 3650).map(r => r.date)).toContain('2026-10-11');
    expect(db.getDailyActivity('gB', 1)).toEqual([]);
  });
});
