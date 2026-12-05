const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('utils/applyConfig.js — دوال التحليل', () => {
  let db, tmpPath, applyConfig;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    applyConfig = require('../utils/applyConfig');
  });
  afterEach(() => cleanupTestDb(tmpPath));

  test('بلا تخصيص: القيم الثابتة (سلوك سيرفر الصيانة الحالي محفوظ 100%)', () => {
    expect(applyConfig.getResultsChannelId('guild-new')).toBe(applyConfig.PublicResultsChannelId);
    expect(applyConfig.getReviewChannelId('guild-new', 'edara')).toBe(applyConfig.Types.edara.ChannelLog);
    expect(applyConfig.getApprovedRoleIds('guild-new', 'edara')).toEqual(applyConfig.Types.edara.RoleId);
  });

  test('بعد التخصيص: قيمة السيرفر تُستخدم، لا الثابتة — وسيرفر آخر غير مُخصَّص يبقى على الثابتة', () => {
    db.setConfigOverride('guild-A', 'APPLY_RESULTS_CHANNEL_ID', 'chan-A-results');
    db.setConfigOverride('guild-A', 'APPLY_REVIEW_CHANNEL_ID', 'chan-A-review');
    db.setConfigOverride('guild-A', 'APPLY_APPROVED_ROLE_IDS', ['role-A1', 'role-A2']);

    expect(applyConfig.getResultsChannelId('guild-A')).toBe('chan-A-results');
    expect(applyConfig.getReviewChannelId('guild-A', 'edara')).toBe('chan-A-review');
    expect(applyConfig.getApprovedRoleIds('guild-A', 'edara')).toEqual(['role-A1', 'role-A2']);

    expect(applyConfig.getResultsChannelId('guild-B')).toBe(applyConfig.PublicResultsChannelId);
    expect(applyConfig.getApprovedRoleIds('guild-B', 'edara')).toEqual(applyConfig.Types.edara.RoleId);
  });

  test('APPLY_APPROVED_ROLE_IDS = مصفوفة فاضية صراحة يُعامَل كـ"غير مخصَّص" (رجوع للثابتة، لا صفر رتب بالخطأ)', () => {
    db.setConfigOverride('guild-A', 'APPLY_APPROVED_ROLE_IDS', []);
    expect(applyConfig.getApprovedRoleIds('guild-A', 'edara')).toEqual(applyConfig.Types.edara.RoleId);
  });
});

describe('utils/applyHandler.js resolveApplicationDecision — منح الرتب يستخدم القائمة الفعلية', () => {
  let db, tmpPath, resolveApplicationDecision;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    jest.doMock('discord.js', () => new Proxy({}, {
      get: (_, name) => {
        const chain = () => new Proxy(function () {}, { get: (t, p) => (p === 'then' ? undefined : () => chain()) });
        return name === 'ButtonStyle' ? { Success: 3, Danger: 4 } : function Builder() { return chain(); };
      },
    }));
    jest.doMock('../utils/guildBranding', () => ({ applyGuildBranding: (e) => e }));
    ({ resolveApplicationDecision } = require('../utils/applyHandler'));
  });
  afterEach(() => cleanupTestDb(tmpPath));

  function makeGuild(guildId, rolesById, addSpy) {
    return {
      id: guildId, name: 'Test Guild', iconURL: () => null,
      roles: { cache: { get: (id) => rolesById[id] } },
      members: {
        fetch: async () => ({ roles: { add: addSpy }, user: { id: 'applicant-1' } }),
      },
      client: { users: { fetch: async () => null } },
    };
  }

  test('إصلاح تصحيحي: كل الرتب المضبوطة (مصفوفة) تُمنح فعلياً — لا .get(array) الذي لا يطابق أبداً', async () => {
    const applicationId = db.createApplication('applicant-1', 'guild-A', 'edara', { q1: 'a' });
    const addSpy = jest.fn(async () => {});
    const guild = makeGuild('guild-A', { 'role-A1': { id: 'role-A1' }, 'role-A2': { id: 'role-A2' } }, addSpy);
    db.setConfigOverride('guild-A', 'APPLY_APPROVED_ROLE_IDS', ['role-A1', 'role-A2']);

    const result = await resolveApplicationDecision(guild, { id: applicationId, type: 'edara', user_id: 'applicant-1', answers: '{}' }, 'accept', 'staff-1', null);
    expect(result.ok).toBe(true);
    expect(result.roleAssigned).toBe(true);
    expect(addSpy).toHaveBeenCalledTimes(2);
    expect(addSpy).toHaveBeenCalledWith({ id: 'role-A1' });
    expect(addSpy).toHaveBeenCalledWith({ id: 'role-A2' });
  });

  test('رتبة مضبوطة غير موجودة فعلياً بالسيرفر تُتجاهل بأمان (لا استثناء)، والباقي يُمنح', async () => {
    const applicationId = db.createApplication('applicant-1', 'guild-A', 'edara', { q1: 'a' });
    const addSpy = jest.fn(async () => {});
    const guild = makeGuild('guild-A', { 'role-A2': { id: 'role-A2' } }, addSpy); // role-A1 غير موجودة
    db.setConfigOverride('guild-A', 'APPLY_APPROVED_ROLE_IDS', ['role-A1', 'role-A2']);

    const result = await resolveApplicationDecision(guild, { id: applicationId, type: 'edara', user_id: 'applicant-1', answers: '{}' }, 'accept', 'staff-1', null);
    expect(result.roleAssigned).toBe(true);
    expect(addSpy).toHaveBeenCalledTimes(1);
  });

  test('عزل السيرفرات: رتب سيرفر A لا تُمنح لطلب سيرفر B', async () => {
    const applicationId = db.createApplication('applicant-1', 'guild-B', 'edara', { q1: 'a' });
    const addSpy = jest.fn(async () => {});
    const guild = makeGuild('guild-B', {}, addSpy);
    db.setConfigOverride('guild-A', 'APPLY_APPROVED_ROLE_IDS', ['role-A1']);
    const result = await resolveApplicationDecision(guild, { id: applicationId, type: 'edara', user_id: 'applicant-1', answers: '{}' }, 'accept', 'staff-1', null);
    expect(result.roleAssigned).toBe(false);
    expect(addSpy).not.toHaveBeenCalled();
  });
});
