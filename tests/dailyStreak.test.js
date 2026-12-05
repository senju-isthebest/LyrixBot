const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const inter = (guildId, userId) => ({ guildId, user: { id: userId }, reply: jest.fn(async () => {}) });

describe('daily streak', () => {
  let db, tmpPath, daily, setConfig;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); daily = require('../commands/daily'); ({ setConfig } = require('../utils/configResolver')); });
  afterEach(() => cleanupTestDb(tmpPath));
  const enable = (g, over = {}) => { setConfig(g, 'DAILY_ENABLED', true); for (const [k, v] of Object.entries(over)) setConfig(g, k, v); };
  const setLast = (g, u, offsetDays) => db.db.prepare("UPDATE daily_streaks SET last_day = date('now','localtime', ?) WHERE guild_id=? AND user_id=?").run(`${offsetDays} day`, g, u);

  test('معطّل افتراضياً: لا مطالبة ولا نقاط', async () => {
    const i = inter('gA', 'u1'); await daily.execute(i);
    expect(i.reply.mock.calls[0][0].content).toContain('غير مفعّلة');
    expect(db.getDailyStreak('gA', 'u1')).toBeNull();
    expect(db.getUser('u1', 'gA').points).toBe(0);
  });

  test('أول مطالبة: أساس فقط وتتابع 1؛ الثانية بنفس اليوم مرفوضة بلا نقاط', async () => {
    enable('gA', { DAILY_BASE_POINTS: 10, DAILY_STREAK_BONUS: 2 });
    await daily.execute(inter('gA', 'u1'));
    expect(db.getUser('u1', 'gA').points).toBe(10);
    const again = inter('gA', 'u1'); await daily.execute(again);
    expect(again.reply.mock.calls[0][0].content).toContain('بالفعل');
    expect(db.getUser('u1', 'gA').points).toBe(10);
    expect(db.getDailyStreak('gA', 'u1')).toMatchObject({ streak: 1, total_claims: 1 });
  });

  test('تتابع الأمس يزيد البونص؛ بسقف DAILY_STREAK_CAP', async () => {
    enable('gA', { DAILY_BASE_POINTS: 10, DAILY_STREAK_BONUS: 2, DAILY_STREAK_CAP: 2 });
    await daily.execute(inter('gA', 'u1'));          // 10  (streak 1)
    setLast('gA', 'u1', -1); await daily.execute(inter('gA', 'u1')); // +12 (streak 2)
    setLast('gA', 'u1', -1); await daily.execute(inter('gA', 'u1')); // +14 (streak 3)
    setLast('gA', 'u1', -1); await daily.execute(inter('gA', 'u1')); // +14 (cap) (streak 4)
    expect(db.getUser('u1', 'gA').points).toBe(10 + 12 + 14 + 14);
    expect(db.getDailyStreak('gA', 'u1')).toMatchObject({ streak: 4, best_streak: 4, total_claims: 4 });
  });

  test('انقطاع يوم يصفّر التتابع لكن يحفظ الأفضل', async () => {
    enable('gA', { DAILY_BASE_POINTS: 1, DAILY_STREAK_BONUS: 1 });
    await daily.execute(inter('gA', 'u1'));
    setLast('gA', 'u1', -1); await daily.execute(inter('gA', 'u1'));
    setLast('gA', 'u1', -3); await daily.execute(inter('gA', 'u1'));
    expect(db.getDailyStreak('gA', 'u1')).toMatchObject({ streak: 1, best_streak: 2 });
  });

  test('سباق: 10 مطالبات متزامنة لنفس العضو ⇒ مكافأة واحدة فقط', async () => {
    enable('gA', { DAILY_BASE_POINTS: 7 });
    const rs = await Promise.all(Array.from({ length: 10 }, () => daily.execute(inter('gA', 'u1'))));
    expect(rs).toHaveLength(10);
    expect(db.getUser('u1', 'gA').points).toBe(7);
    expect(db.getDailyStreak('gA', 'u1').total_claims).toBe(1);
  });

  test('عزل السيرفرات: الإعداد والتتابع والنقاط لكل سيرفر لحاله', async () => {
    enable('gA', { DAILY_BASE_POINTS: 50 });
    const iB = inter('gB', 'u1'); await daily.execute(iB);          // gB معطّل
    expect(iB.reply.mock.calls[0][0].content).toContain('غير مفعّلة');
    await daily.execute(inter('gA', 'u1'));
    expect(db.getUser('u1', 'gA').points).toBe(50);
    expect(db.getUser('u1', 'gB').points).toBe(0);
    expect(db.getDailyStreak('gB', 'u1')).toBeNull();
  });

  test('مكافأة صفر (أساس 0): تُحجز المطالبة بلا نقاط ولا سجل نقاط', () => {
    const r = db.claimDaily('gA', 'u2', () => 0);
    expect(r).toMatchObject({ claimed: true, points: 0 });
    expect(db.getUser('u2', 'gA').points).toBe(0);
  });

  test('فشل إضافة النقاط يتراجع عن حجز اليوم (معاملة واحدة)', () => {
    expect(() => db.claimDaily('gA', 'u3', () => { throw new Error('boom'); })).toThrow('boom');
    expect(db.getDailyStreak('gA', 'u3')).toBeNull();
  });
});
