const path = require('path');
const Database = require('better-sqlite3');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const REAL_GUILD = '999888777666555444';

describe('هجرة guild_id القديمة — إصلاح باگ اسم متغير البيئة (GUILD_ID لا DISCORD_GUILD_ID)', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => {
    delete process.env.GUILD_ID;
    delete process.env.DISCORD_GUILD_ID;
    cleanupTestDb(tmpPath);
  });

  test('هجرة طازجة على مخطط قديم (بدون guild_id): تستخدم GUILD_ID الحقيقي، مو DISCORD_GUILD_ID', () => {
    db.setCommandEnabled('ban', 'whatever', false); // يضمن وجود صف بـ command_settings قبل ما نرجعه
    const raw = new Database(tmpPath);
    raw.exec(`
      CREATE TABLE command_settings_old (
        command_name TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL DEFAULT 1,
        allowed_channel_ids TEXT NOT NULL DEFAULT '[]',
        allowed_role_ids TEXT NOT NULL DEFAULT '[]',
        cooldown_seconds INTEGER NOT NULL DEFAULT 3,
        updated_at TEXT
      );
    `);
    raw.exec(`INSERT INTO command_settings_old (command_name, enabled) VALUES ('ban', 0);`);
    raw.exec('DROP TABLE command_settings');
    raw.exec('ALTER TABLE command_settings_old RENAME TO command_settings');
    raw.close();

    process.env.GUILD_ID = REAL_GUILD;
    process.env.DATABASE_PATH = tmpPath;
    jest.resetModules();
    const migrated = require('../utils/database');

    expect(migrated.getCommandSettings('ban', REAL_GUILD).enabled).toBe(0);
    expect(migrated.getCommandSettings('ban', '').enabled).toBe(1); // '' ما فيها شيء (الافتراضي النظيف)
  });

  test('ترميم صفوف يتيمة موجودة مسبقاً تحت guild_id=\'\' (قاعدة تضررت من الباگ فعلياً)', () => {
    db.setCommandEnabled('kick', '', false);
    db.replaceApplyQuestions('staff', '', [{ question_key: 'why', label: 'ليه تبي تنضم؟' }]);

    process.env.GUILD_ID = REAL_GUILD;
    process.env.DATABASE_PATH = tmpPath;
    jest.resetModules();
    const repaired = require('../utils/database');

    expect(repaired.getCommandSettings('kick', REAL_GUILD).enabled).toBe(0);
    const questions = repaired.getApplyQuestions('staff', REAL_GUILD);
    expect(questions).toHaveLength(1);
    expect(questions[0].question_key).toBe('why');
  });

  test('لا يلمس أي شيء لو GUILD_ID غير مضبوط — ما نخمّن السيرفر الحقيقي', () => {
    db.setCommandEnabled('warn', '', false);
    delete process.env.GUILD_ID;
    delete process.env.DISCORD_GUILD_ID;
    process.env.DATABASE_PATH = tmpPath;
    jest.resetModules();
    const untouched = require('../utils/database');

    expect(untouched.getCommandSettings('warn', '').enabled).toBe(0); // بقي كما هو
    expect(untouched.getCommandSettings('warn', REAL_GUILD).enabled).toBe(1); // ما انتقل لأي مكان
  });

  test('لا يستبدل صفاً حقيقياً موجوداً أصلاً على guild_id الحقيقي (تعارض = تجاهل اليتيم بأمان)', () => {
    db.setCommandEnabled('purge', '', true); // اليتيم القديم: enabled=true
    db.setCommandEnabled('purge', REAL_GUILD, false); // الصف الحقيقي المُعاد ضبطه: enabled=false

    process.env.GUILD_ID = REAL_GUILD;
    process.env.DATABASE_PATH = tmpPath;
    jest.resetModules();
    const migrated = require('../utils/database');

    expect(migrated.getCommandSettings('purge', REAL_GUILD).enabled).toBe(0);
    expect(migrated.getCommandSettings('purge', '').enabled).toBe(1);
  });

  test('إعادة تحميل database.js مرتين متتاليتين بعد الترميم لا ترمي (idempotent)', () => {
    db.setCommandEnabled('afk', '', false);
    process.env.GUILD_ID = REAL_GUILD;
    process.env.DATABASE_PATH = tmpPath;
    jest.resetModules();
    require('../utils/database');
    jest.resetModules();
    expect(() => require('../utils/database')).not.toThrow();
  });
});
