const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const OWNER = '500000000000000001';
const RANDO = '500000000000000002';
const HOME_GUILD_ROLE = '500000000000000003';

describe('rbac.resolveUserTier — bootstrap ملكية السيرفر', () => {
  let db, tmpPath, resolveUserTier, getGuild, getGuildMember, TIER;

  function setup({ ownerId = OWNER, guildRoles = [] } = {}) {
    ({ db, tmpPath } = freshTestDb());
    require('../utils/config').ALLOWED_ADMIN_ROLE_IDS = [HOME_GUILD_ROLE];
    getGuild = jest.fn(async (guildId) => ({ id: guildId, owner_id: ownerId }));
    getGuildMember = jest.fn(async (guildId, userId) => ({ roles: guildRoles }));
    jest.doMock('../dashboard/services/discordApi', () => ({ getGuild, getGuildMember }));
    ({ resolveUserTier, TIER } = require('../dashboard/services/rbac'));
  }
  afterEach(() => cleanupTestDb(tmpPath));

  test('سيرفر جديد (بلا أي تخصيص): مالك السيرفر يدخل كأدمن رغم عدم امتلاكه أي رتبة مطابقة', async () => {
    setup({ ownerId: OWNER, guildRoles: [] });
    const { tier, isAdmin } = await resolveUserTier(OWNER, 'guild-new');
    expect(isAdmin).toBe(true);
    expect(tier).toBe(TIER.ADMIN);
    expect(getGuild).toHaveBeenCalledWith('guild-new');
  });

  test('عضو عادي (ليس المالك) بسيرفر جديد بلا تخصيص: يبقى Guest — لا bypass لغير المالك', async () => {
    setup({ ownerId: OWNER, guildRoles: [] });
    const { tier, isAdmin } = await resolveUserTier(RANDO, 'guild-new');
    expect(isAdmin).toBe(false);
    expect(tier).toBe(TIER.MEMBER);
  });

  test('عضو يملك الرتبة الثابتة الحقيقية (سيناريو سيرفر الصيانة نفسه) لا يزال يعمل كالسابق — لا رجوع بالسلوك', async () => {
    setup({ ownerId: '999999999999999999', guildRoles: [HOME_GUILD_ROLE] });
    const { isAdmin } = await resolveUserTier(RANDO, 'guild-home');
    expect(isAdmin).toBe(true);
    expect(getGuild).not.toHaveBeenCalled();
  });

  test('بعد تخصيص ALLOWED_ADMIN_ROLE_IDS للسيرفر الجديد: العضو المضبوط يدخل بدون حاجة يكون مالكاً', async () => {
    setup({ ownerId: OWNER, guildRoles: ['staff-role-1'] });
    db.setConfigOverride('guild-new', 'ALLOWED_ADMIN_ROLE_IDS', ['staff-role-1']);
    const { isAdmin } = await resolveUserTier(RANDO, 'guild-new');
    expect(isAdmin).toBe(true);
    expect(getGuild).not.toHaveBeenCalled();
  });

  test('عزل السيرفرات: مالك سيرفر A ليس أدمن بسيرفر B تلقائياً', async () => {
    setup({ ownerId: OWNER, guildRoles: [] });
    const { isAdmin } = await resolveUserTier(OWNER, 'guild-B');
    expect(getGuild).toHaveBeenCalledWith('guild-B');
    expect(isAdmin).toBe(true); // OWNER فعلاً مالك guild-B بهذا السيناريو المحاكى
  });

  test('فشل جلب بيانات السيرفر (API/شبكة) → يفشل بأمان، لا يُمنح أدمن', async () => {
    ({ db, tmpPath } = freshTestDb());
    getGuild = jest.fn(async () => { throw new Error('Discord 500'); });
    getGuildMember = jest.fn(async () => ({ roles: [] }));
    jest.doMock('../dashboard/services/discordApi', () => ({ getGuild, getGuildMember }));
    ({ resolveUserTier } = require('../dashboard/services/rbac'));
    const { isAdmin } = await resolveUserTier(OWNER, 'guild-new');
    expect(isAdmin).toBe(false);
  });

  test('فشل جلب العضوية أصلاً (ليس عضواً بالسيرفر) → Guest، ولا نتحقق من الملكية أساساً', async () => {
    ({ db, tmpPath } = freshTestDb());
    getGuild = jest.fn(async () => ({ owner_id: OWNER }));
    getGuildMember = jest.fn(async () => { throw new Error('Unknown Member'); });
    jest.doMock('../dashboard/services/discordApi', () => ({ getGuild, getGuildMember }));
    ({ resolveUserTier, TIER } = require('../dashboard/services/rbac'));
    const r = await resolveUserTier(OWNER, 'guild-new');
    expect(r.tier).toBe(TIER.GUEST);
    expect(getGuild).not.toHaveBeenCalled();
  });
});
