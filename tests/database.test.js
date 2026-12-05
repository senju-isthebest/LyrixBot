const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('database.js — نظام النقاط الأساسي', () => {
  let db;
  let tmpPath;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
  });

  afterEach(() => {
    cleanupTestDb(tmpPath);
  });

  test('addPoints يزيد النقاط ويرجع الرصيد الجديد', () => {
    const newTotal = db.addPoints('user1', 'guildA', 10, 'اختبار');
    expect(newTotal).toBe(10);
    expect(db.getUser('user1', 'guildA').points).toBe(10);
  });

  test('addPoints لا يسمح بنقاط سالبة (يتوقف عند 0)', () => {
    db.addPoints('user1', 'guildA', 5, 'اختبار');
    const result = db.addPoints('user1', 'guildA', -100, 'خصم كبير');
    expect(result).toBe(0);
  });

  test('setPoints يعيّن قيمة مطلقة بدل الإضافة', () => {
    db.addPoints('user1', 'guildA', 10, 'اختبار');
    db.setPoints('user1', 'guildA', 50, 'تعيين مباشر');
    expect(db.getUser('user1', 'guildA').points).toBe(50);
  });

  test('resetUser يصفّر النقاط وعدد الرسائل ودقائق الصوت', () => {
    db.addPoints('user1', 'guildA', 30, 'اختبار');
    db.resetUser('user1', 'guildA');
    const user = db.getUser('user1', 'guildA');
    expect(user.points).toBe(0);
    expect(user.message_count).toBe(0);
    expect(user.voice_minutes).toBe(0);
  });
});

describe('database.js — عزل البيانات بين السيرفرات (Multi-Guild)', () => {
  let db;
  let tmpPath;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
  });

  afterEach(() => {
    cleanupTestDb(tmpPath);
  });

  test('نفس المستخدم بسيرفرين مختلفين له رصيد نقاط منفصل تماماً', () => {
    db.addPoints('user1', 'guildA', 100, 'نقاط سيرفر أ');
    db.addPoints('user1', 'guildB', 5, 'نقاط سيرفر ب');

    expect(db.getUser('user1', 'guildA').points).toBe(100);
    expect(db.getUser('user1', 'guildB').points).toBe(5);
  });

  test('لوحة الصدارة بسيرفر معيّن لا تُظهر مستخدمين من سيرفر آخر', () => {
    db.addPoints('userA1', 'guildA', 50, 'اختبار');
    db.addPoints('userB1', 'guildB', 999, 'اختبار');

    const leaderboardA = db.getLeaderboard('guildA');
    expect(leaderboardA.some(u => u.user_id === 'userB1')).toBe(false);
    expect(leaderboardA.find(u => u.user_id === 'userA1').points).toBe(50);
  });

  test('إعدادات الأوامر (command_settings) معزولة بين السيرفرات', () => {
    db.setCommandEnabled('ban', 'guildA', false);
    db.setCommandEnabled('ban', 'guildB', true);

    expect(db.getCommandSettings('ban', 'guildA').enabled).toBe(0);
    expect(db.getCommandSettings('ban', 'guildB').enabled).toBe(1);
  });

  test('تقييد قناة/رتبة لأمر بسيرفر واحد ما يأثر على نفس الأمر بسيرفر ثاني', () => {
    db.setCommandRestrictions('kick', 'guildA', ['chan1'], ['role1']);
    db.setCommandRestrictions('kick', 'guildB', ['chan2'], ['role2']);

    expect(db.getCommandSettings('kick', 'guildA').allowed_channel_ids).toEqual(['chan1']);
    expect(db.getCommandSettings('kick', 'guildB').allowed_channel_ids).toEqual(['chan2']);
  });

  test('هوية Lyrix المعروضة معزولة لكل سيرفر', () => {
    db.setGuildBotProfile('guildA', 'guild_name', 'Aurora', 'ownerA');
    db.setGuildBotProfile('guildA', 'guild_accent', '#aa66ff', 'ownerA');
    db.setGuildBotProfile('guildB', 'guild_name', 'Orbit', 'ownerB');

    expect(db.getGuildBotProfile('guildA').display_name).toBe('Aurora');
    expect(db.getGuildBotProfile('guildA').accent_color).toBe('#aa66ff');
    expect(db.getGuildBotProfile('guildB').display_name).toBe('Orbit');
    expect(db.getGuildBotProfile('guildB').accent_color).toBeNull();
  });

  test('getAllCommandSettings يرجع فقط إعدادات السيرفر المطلوب', () => {
    db.setCommandEnabled('ban', 'guildA', false);
    db.setCommandEnabled('kick', 'guildA', false);
    db.setCommandEnabled('warn', 'guildB', false);

    const allA = db.getAllCommandSettings('guildA');
    expect(allA.map(s => s.command_name).sort()).toEqual(['ban', 'kick']);
    expect(allA.some(s => s.command_name === 'warn')).toBe(false);
  });

  test('أسئلة التقديم (apply_questions) معزولة بين السيرفرات', () => {
    db.replaceApplyQuestions('staff', 'guildA', [{ question_key: 'why', label: 'ليه تبي تنضم؟' }]);
    db.replaceApplyQuestions('staff', 'guildB', [{ question_key: 'exp', label: 'خبرتك السابقة؟' }]);

    const qA = db.getApplyQuestions('staff', 'guildA');
    const qB = db.getApplyQuestions('staff', 'guildB');
    expect(qA).toHaveLength(1);
    expect(qA[0].question_key).toBe('why');
    expect(qB).toHaveLength(1);
    expect(qB[0].question_key).toBe('exp');
  });

  test('لا يوجد أي تأثير جانبي إذا سيرفر واحد فقط يستخدم البوت (توافق مع الإصدار القديم)', () => {
    // يحاكي تنصيب سيرفر واحد قديم: كل الاستدعاءات بنفس guildId فقط
    db.setCommandEnabled('ban', 'legacyGuild', false);
    db.addPoints('user1', 'legacyGuild', 20, 'اختبار');

    expect(db.getCommandSettings('ban', 'legacyGuild').enabled).toBe(0);
    expect(db.getUser('user1', 'legacyGuild').points).toBe(20);
  });
});
