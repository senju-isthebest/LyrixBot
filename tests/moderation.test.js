const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

function fakeRole(id) {
  return { id };
}

function fakeMember({ isAdmin = false, roleIds = [] } = {}, guildId = 'guildA') {
  return {
    permissions: { has: () => isAdmin },
    guild: { id: guildId },
    roles: { cache: { some: (fn) => roleIds.map(fakeRole).some(fn) } },
  };
}

function fakeGuild(id = 'guildA') {
  return { id, name: 'Test Guild', channels: { cache: new Map() } };
}

function fakeTarget(id = 'target1') {
  return { id, send: () => Promise.resolve() };
}

describe('moderation.js — صلاحيات الإشراف (isModerator / isBanModerator)', () => {
  let tmpPath;
  let moderation;
  let configResolver;

  beforeEach(() => {
    const fresh = freshTestDb();
    tmpPath = fresh.tmpPath;
    moderation = require('../utils/moderation');
    // eslint-disable-next-line global-require
    configResolver = require('../utils/configResolver');
  });

  afterEach(() => {
    cleanupTestDb(tmpPath);
  });

  test('الأدمن (Administrator) يُعتبر مشرفاً دائماً حتى بدون أي رتبة إشراف', () => {
    const member = fakeMember({ isAdmin: true, roleIds: [] });
    expect(moderation.isModerator(member)).toBe(true);
    expect(moderation.isBanModerator(member)).toBe(true);
  });

  test('عضو بدون صلاحيات وبدون رتبة إشراف مضبوطة = مو مشرف', () => {
    const member = fakeMember({ isAdmin: false, roleIds: [] });
    expect(moderation.isModerator(member)).toBe(false);
  });

  test('عضو برتبة مضبوطة كإشراف من لوحة التحكم = مشرف', () => {
    configResolver.setConfig('guildA', 'MODERATION_ROLE_IDS', ['modRole1']);
    const member = fakeMember({ isAdmin: false, roleIds: ['modRole1'] });
    expect(moderation.isModerator(member)).toBe(true);
  });

  test('رتبة إشراف بسيرفر A لا تمنح صلاحية بسيرفر B (تحقق من العزل متعدد السيرفرات)', () => {
    configResolver.setConfig('guildA', 'MODERATION_ROLE_IDS', ['modRole1']);
    const memberOnGuildB = fakeMember({ isAdmin: false, roleIds: ['modRole1'] }, 'guildB');
    expect(moderation.isModerator(memberOnGuildB)).toBe(false);
  });

  test('isBanModerator يرجع لمنطق isModerator لو ما فيه رتب حظر مخصّصة', () => {
    configResolver.setConfig('guildA', 'MODERATION_ROLE_IDS', ['modRole1']);
    const member = fakeMember({ isAdmin: false, roleIds: ['modRole1'] });
    expect(moderation.isBanModerator(member)).toBe(true);
  });

  test('isBanModerator يرفض مشرف عادي لو فيه رتب حظر مخصّصة منفصلة', () => {
    configResolver.setConfig('guildA', 'MODERATION_ROLE_IDS', ['modRole1']);
    configResolver.setConfig('guildA', 'MODERATION_BAN_ROLE_IDS', ['banRole1']);
    const regularMod = fakeMember({ isAdmin: false, roleIds: ['modRole1'] });
    expect(moderation.isModerator(regularMod)).toBe(true);
    expect(moderation.isBanModerator(regularMod)).toBe(false);
  });
});

describe('moderation.js — warnUser / listWarnings / clearUserWarnings', () => {
  let tmpPath;
  let moderation;

  beforeEach(() => {
    const fresh = freshTestDb();
    tmpPath = fresh.tmpPath;
    // eslint-disable-next-line global-require
    moderation = require('../utils/moderation');
  });

  afterEach(() => {
    cleanupTestDb(tmpPath);
  });

  test('warnUser يسجّل تحذيراً جديداً ويرجع عدد التحذيرات الصحيح', async () => {
    const guild = fakeGuild();
    const target = fakeTarget();
    const moderator = fakeTarget('mod1');

    const result = await moderation.warnUser(guild, target, moderator, 'سبام');
    expect(result.ok).toBe(true);
    expect(result.count).toBe(1);
  });

  test('تحذيرات متعددة لنفس العضو تتراكم بالعدد الصحيح', async () => {
    const guild = fakeGuild();
    const target = fakeTarget();
    const moderator = fakeTarget('mod1');

    await moderation.warnUser(guild, target, moderator, 'سبب 1');
    const second = await moderation.warnUser(guild, target, moderator, 'سبب 2');
    expect(second.count).toBe(2);

    const list = moderation.listWarnings(guild.id, target.id);
    expect(list).toHaveLength(2);
  });

  test('clearUserWarnings يصفّر التحذيرات النشطة', async () => {
    const guild = fakeGuild();
    const target = fakeTarget();
    const moderator = fakeTarget('mod1');

    await moderation.warnUser(guild, target, moderator, 'سبب');
    await moderation.warnUser(guild, target, moderator, 'سبب ثاني');

    const clearResult = await moderation.clearUserWarnings(guild, target, moderator);
    expect(clearResult.removed).toBe(2);
    expect(moderation.listWarnings(guild.id, target.id)).toHaveLength(0);
  });

  test('تحذيرات عضو بسيرفر A لا تظهر لنفس العضو بسيرفر B', async () => {
    const guildA = fakeGuild('guildA');
    const guildB = fakeGuild('guildB');
    const target = fakeTarget();
    const moderator = fakeTarget('mod1');

    await moderation.warnUser(guildA, target, moderator, 'مخالفة بسيرفر أ');

    expect(moderation.listWarnings('guildA', target.id)).toHaveLength(1);
    expect(moderation.listWarnings('guildB', target.id)).toHaveLength(0);
  });
});
