const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('getPromotionTiers / setPromotionTiers — طبقة قاعدة البيانات', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('سيرفر جديد بلا أي ضبط = مصفوفة فاضية (لا يرث آيديات رتب سيرفر آخر)', () => {
    expect(db.getPromotionTiers('freshGuild')).toEqual([]);
  });

  test('setPromotionTiers يحفظ الترتيب فعلياً (الهرمية = ترتيب المصفوفة)', () => {
    db.setPromotionTiers('g1', [
      { name: 'Junior', role_id: 'r1', points_required: 10 },
      { name: 'Senior', role_id: 'r2', points_required: 50 },
    ]);
    const tiers = db.getPromotionTiers('g1');
    expect(tiers.map(t => t.name)).toEqual(['Junior', 'Senior']);
    expect(tiers[0].points_required).toBe(10);
  });

  test('points_required: null (أعلى رتبة) يبقى null فعلياً — لا يتحول لـ 0', () => {
    db.setPromotionTiers('g1', [
      { name: 'Top', role_id: 'r1', points_required: null },
    ]);
    expect(db.getPromotionTiers('g1')[0].points_required).toBeNull();
  });

  test('استدعاء setPromotionTiers ثانية يستبدل بالكامل (لا يراكم فوق القديم)', () => {
    db.setPromotionTiers('g1', [{ name: 'A', role_id: 'r1', points_required: 10 }]);
    db.setPromotionTiers('g1', [{ name: 'B', role_id: 'r2', points_required: 20 }]);
    const tiers = db.getPromotionTiers('g1');
    expect(tiers).toHaveLength(1);
    expect(tiers[0].name).toBe('B');
  });

  test('عزل كامل بين السيرفرات — تعديل سيرفر A لا يمس سيرفر B إطلاقاً', () => {
    db.setPromotionTiers('guildA', [{ name: 'A-Tier', role_id: 'rA', points_required: 5 }]);
    expect(db.getPromotionTiers('guildB')).toEqual([]);
    db.setPromotionTiers('guildB', [{ name: 'B-Tier', role_id: 'rB', points_required: 5 }]);
    expect(db.getPromotionTiers('guildA')).toHaveLength(1);
    expect(db.getPromotionTiers('guildA')[0].name).toBe('A-Tier');
  });
});

describe('utils/promotionChecker.js — لكل سيرفر بمفرده الآن (كان مصفوفة عالمية واحدة)', () => {
  let db, tmpPath;
  let checker;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    jest.resetModules();
    process.env.DATABASE_PATH = tmpPath;
    checker = require('../utils/promotionChecker');
    db.setPromotionTiers('guildA', [
      { name: 'Junior', role_id: 'roleJuniorA', points_required: 10 },
      { name: 'Senior', role_id: 'roleSeniorA', points_required: 50 },
    ]);
    db.setPromotionTiers('guildB', [
      { name: 'Rookie', role_id: 'roleRookieB', points_required: 5 },
    ]);
  });
  afterEach(() => cleanupTestDb(tmpPath));

  function fakeMember(guildId, roleIds) {
    return { guild: { id: guildId }, user: { bot: false }, roles: { cache: { has: (id) => roleIds.includes(id) } } };
  }

  test('getMemberCurrentTier: يقرأ هرمية سيرفر العضو بالذات (member.guild.id)، لا سيرفر آخر', () => {
    const member = fakeMember('guildA', ['roleJuniorA']);
    const { tier, tierIndex } = checker.getMemberCurrentTier(member);
    expect(tier.name).toBe('Junior');
    expect(tierIndex).toBe(0);
  });

  test('نفس رتبة الـ id لكن بسيرفر ثاني ما تطابق شيء — كل سيرفر له هرميته الخاصة', () => {
    // roleJuniorA ما له معنى إطلاقاً بـ guildB
    const member = fakeMember('guildB', ['roleJuniorA']);
    const { tier } = checker.getMemberCurrentTier(member);
    expect(tier).toBeNull();
  });

  test('getTierFromRoleIds: يحتاج guildId صراحة (لا member.guild متاح بمصدر REST)، ويعزل صح', () => {
    const resultA = checker.getTierFromRoleIds(['roleJuniorA'], 'guildA');
    expect(resultA.tier.name).toBe('Junior');
    const resultB = checker.getTierFromRoleIds(['roleJuniorA'], 'guildB'); // نفس الـ id، سيرفر مختلف
    expect(resultB.tier).toBeNull();
  });

  test('validateTierOrder(client): يفحص كل سيرفر البوت فيه فعلياً بمفرده، ما يطيح لو client غير ممرَّر', () => {
    const fakeClient = { guilds: { cache: new Map([['guildA', {}], ['guildB', {}]]) } };
    expect(() => checker.validateTierOrder(fakeClient)).not.toThrow();
    expect(() => checker.validateTierOrder()).not.toThrow(); // بلا client = بلا سيرفرات للفحص، لا رمي استثناء
  });

  test('checkPromotion: مؤهل فعلاً (نقاط كافية + فيه رتبة تالية) → يرجع nextTier من هرمية سيرفره', async () => {
    const fakeGuild = {
      members: { fetch: async () => fakeMember('guildA', ['roleJuniorA']) },
    };
    const fakeClient = { guilds: { cache: new Map([['guildA', fakeGuild]]) } };
    const result = await checker.checkPromotion(fakeClient, 'u1', 'guildA', 15); // 15 >= 10 المطلوبة لـ Junior
    expect(result).not.toBeNull();
    expect(result.nextTier.name).toBe('Senior');
  });
});
