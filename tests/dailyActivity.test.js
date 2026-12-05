const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('utils/database — نشاط يومي (daily_activity)', () => {
  let db, tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('recordMessage يزيد message_count اليومي فعلياً، وليس فقط المجموع التراكمي', () => {
    db.recordMessage('user1', 'guildA', 999999); // عتبة عالية حتى ما يمنح نقاط ويعقّد الاختبار
    db.recordMessage('user2', 'guildA', 999999);
    const n = new Date(); const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
    const activity = db.getDailyActivity('guildA', 30);
    expect(activity).toHaveLength(1);
    expect(activity[0].date).toBe(today);
    expect(activity[0].message_count).toBe(2);
  });

  test('recordVoiceMinute يزيد voice_minutes اليومي بمعزل عن message_count', () => {
    db.recordVoiceMinute('user1', 'guildA', 999999);
    db.recordVoiceMinute('user1', 'guildA', 999999);
    db.recordVoiceMinute('user1', 'guildA', 999999);
    const activity = db.getDailyActivity('guildA', 30);
    expect(activity[0].voice_minutes).toBe(3);
    expect(activity[0].message_count).toBe(0);
  });

  test('نشاط سيرفر لا يظهر بسيرفر آخر', () => {
    db.recordMessage('user1', 'guildA', 999999);
    expect(db.getDailyActivity('guildB', 30)).toHaveLength(0);
  });

  test('getDailyActivity يستثني أيام أقدم من النطاق المطلوب', () => {
    // نحاكي يوم قديم بإدخال صف مباشر بتاريخ قديم يدوياً
    db.db.prepare(`INSERT INTO daily_activity (guild_id, date, message_count) VALUES (?, ?, ?)`)
      .run('guildA', '2020-01-01', 5);
    db.recordMessage('user1', 'guildA', 999999); // اليوم

    const last7 = db.getDailyActivity('guildA', 7);
    expect(last7.find((d) => d.date === '2020-01-01')).toBeUndefined();
    expect(last7.find((d) => d.message_count >= 1)).toBeTruthy();
  });
});
