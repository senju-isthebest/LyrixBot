const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('claimScheduledBonus — مطالبة ذرية للبونص المجدول', () => {
  let db, tmpPath, bonusManager;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    bonusManager = require('../utils/bonusManager');
  });
  afterEach(() => cleanupTestDb(tmpPath));

  function schedule(guildId, over = {}) {
    const now = Math.floor(Date.now() / 1000);
    db.addScheduledBonus({ guildId, multiplier: 2, startTimestamp: now - 10, endTimestamp: now + 3600, activatedById: 'u1', ...over });
    return db.getPendingScheduledBonuses(now + 10)[0];
  }

  test('مطالبة أولى تنجح وتحوّل الصف لـ executed (لا active)', () => {
    const bonus = schedule('guildA');
    expect(db.claimScheduledBonus(bonus.id)).toBe(true);
    const row = db.db.prepare('SELECT status FROM server_bonuses WHERE id = ?').get(bonus.id);
    expect(row.status).toBe('executed');
  });

  test('مطالبة ثانية على نفس الصف (محاكاة إعادة تشغيل بين التفعيل والتعليم) تفشل — بلا تكرار', () => {
    const bonus = schedule('guildA');
    expect(db.claimScheduledBonus(bonus.id)).toBe(true);
    expect(db.claimScheduledBonus(bonus.id)).toBe(false); // ما ينفّذ activateBonus ثانية
  });

  test('بعد التفعيل الكامل: صف نشط واحد بالضبط للسيرفر، لا صفّان', () => {
    const bonus = schedule('guildA');
    expect(db.claimScheduledBonus(bonus.id)).toBe(true);
    bonusManager.activateBonus({ guildId: 'guildA', multiplier: bonus.multiplier, endTimestamp: bonus.end_timestamp, activatedById: bonus.activated_by_id });

    const activeRows = db.db.prepare("SELECT * FROM server_bonuses WHERE guild_id = ? AND status = 'active'").all('guildA');
    expect(activeRows).toHaveLength(1);

    const restored = bonusManager.restoreActiveBonus();
    expect(restored).toBe(1); // ما فيه صف "شبح" إضافي يُحسب
  });
});
