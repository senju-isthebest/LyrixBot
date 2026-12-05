const {
  computeStatValue, renderChannelName, planStatChannelUpdate, updateStatChannels, STAT_CHANNEL_TYPES, MAX_CHANNEL_NAME_LENGTH,
} = require('../utils/statChannels');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { createFakeRouter, invoke } = require('./helpers/fakeRouter');

describe('computeStatValue', () => {
  test('member_count / boost_count من كائن سيرفر (بلا نداء شبكة)', () => {
    expect(computeStatValue({ memberCount: 150, premiumSubscriptionCount: 4 }, 'member_count')).toBe(150);
    expect(computeStatValue({ memberCount: 150, premiumSubscriptionCount: 4 }, 'boost_count')).toBe(4);
  });
  test('قيمة مفقودة (undefined) ترجع 0 بدل NaN', () => {
    expect(computeStatValue({}, 'member_count')).toBe(0);
  });
  test('نوع غير معروف → null (بيانات قديمة/فاسدة، لا نحاول تخمين)', () => {
    expect(computeStatValue({ memberCount: 1 }, 'nope')).toBeNull();
  });
});

describe('renderChannelName', () => {
  test('يستبدل {count} بالقيمة', () => {
    expect(renderChannelName('👥 Members: {count}', 42)).toBe('👥 Members: 42');
  });
  test('يقصّ لحد 100 حرف (حد ديسكورد لاسم القناة)', () => {
    const longTemplate = 'x'.repeat(150) + '{count}';
    const result = renderChannelName(longTemplate, 1);
    expect(result.length).toBe(MAX_CHANNEL_NAME_LENGTH);
  });
});

describe('planStatChannelUpdate — منطق القرار', () => {
  const guild = { memberCount: 100, premiumSubscriptionCount: 2 };
  test('لا تغيير عن آخر قيمة → لا تحديث (يوفّر ميزانية إعادة التسمية المحدودة بديسكورد)', () => {
    const r = planStatChannelUpdate({ stat_type: 'member_count', name_template: '{count}', last_value: 100 }, guild);
    expect(r.needsUpdate).toBe(false);
  });
  test('تغيّرت القيمة → تحديث بالاسم الصحيح', () => {
    const r = planStatChannelUpdate({ stat_type: 'member_count', name_template: '👥 {count}', last_value: 90 }, guild);
    expect(r).toEqual({ needsUpdate: true, value: 100, name: '👥 100' });
  });
  test('أول تشغيل (last_value=null) → دائماً يُحدَّث', () => {
    const r = planStatChannelUpdate({ stat_type: 'boost_count', name_template: 'Boosts: {count}', last_value: null }, guild);
    expect(r.needsUpdate).toBe(true);
    expect(r.value).toBe(2);
  });
});

describe('utils/database.js — طبقة stat_channels', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('إصلاح تصحيحي: updateStatChannelLastValue يحفظ القيمة الصحيحة (ترتيب المعاملات)', () => {
    const id = db.createStatChannel('gA', 'c1', 'member_count', '{count}', 'admin1');
    db.updateStatChannelLastValue(id, 77);
    expect(db.getStatChannels('gA')[0].last_value).toBe(77);
  });

  test('عزل السيرفرات: getStatChannels لا يرجّع صفوف سيرفر آخر', () => {
    db.createStatChannel('gA', 'c1', 'member_count', '{count}', 'admin1');
    db.createStatChannel('gB', 'c2', 'boost_count', '{count}', 'admin2');
    expect(db.getStatChannels('gA')).toHaveLength(1);
    expect(db.getStatChannels('gB')).toHaveLength(1);
    expect(db.getStatChannelCount('gA')).toBe(1);
  });

  test('حذف من سيرفر خاطئ لا يؤثر، ومن السيرفر الصحيح يحذف', () => {
    const id = db.createStatChannel('gA', 'c1', 'member_count', '{count}', 'admin1');
    expect(db.deleteStatChannel(id, 'gB')).toBe(false);
    expect(db.getStatChannels('gA')).toHaveLength(1);
    expect(db.deleteStatChannel(id, 'gA')).toBe(true);
    expect(db.getStatChannels('gA')).toHaveLength(0);
  });

  test('قناة واحدة لا تقبل ربطَين (UNIQUE guild_id+channel_id)', () => {
    db.createStatChannel('gA', 'c1', 'member_count', '{count}', 'admin1');
    expect(() => db.createStatChannel('gA', 'c1', 'boost_count', '{count}', 'admin1')).toThrow();
  });

  test('getAllStatChannels يرجّع صفوف كل السيرفرات (تستخدمها المهمة الدورية بنداء واحد)', () => {
    db.createStatChannel('gA', 'c1', 'member_count', '{count}', 'admin1');
    db.createStatChannel('gB', 'c2', 'boost_count', '{count}', 'admin2');
    expect(db.getAllStatChannels()).toHaveLength(2);
  });
});

describe('updateStatChannels — عزل فشل كل قناة عن البقية (قاعدة إلزامية بالمهام الدورية)', () => {
  function mkClient(guildsById) {
    return { guilds: { cache: { get: (id) => guildsById[id] } } };
  }
  test('قناة سيرفر واحد ترمي (صلاحية ناقصة مثلاً) — بقية السيرفرات تُحدَّث رغم ذلك', async () => {
    const db = {
      getAllStatChannels: () => [
        { id: 1, guild_id: 'gA', channel_id: 'c1', stat_type: 'member_count', name_template: '{count}', last_value: null },
        { id: 2, guild_id: 'gB', channel_id: 'c2', stat_type: 'member_count', name_template: '{count}', last_value: null },
      ],
      updateStatChannelLastValue: jest.fn(),
    };
    const failingChannel = { setName: jest.fn(async () => { throw new Error('Missing Permissions'); }) };
    const okChannel = { setName: jest.fn(async () => {}) };
    const client = mkClient({
      gA: { memberCount: 10, channels: { cache: { get: () => failingChannel } } },
      gB: { memberCount: 20, channels: { cache: { get: () => okChannel } } },
    });
    const result = await updateStatChannels(client, db);
    expect(result).toEqual({ updated: 1, skipped: 0, failed: 1, total: 2 });
    expect(okChannel.setName).toHaveBeenCalledWith('20');
    expect(db.updateStatChannelLastValue).toHaveBeenCalledTimes(1);
    expect(db.updateStatChannelLastValue).toHaveBeenCalledWith(2, 20);
  });

  test('البوت غادر السيرفر أو القناة محذوفة → يتجاوز بصمت (skipped)، لا يرمي', async () => {
    const db = { getAllStatChannels: () => [{ id: 1, guild_id: 'gone', channel_id: 'c1', stat_type: 'member_count', name_template: '{count}', last_value: null }], updateStatChannelLastValue: jest.fn() };
    const client = mkClient({}); // السيرفر غير موجود بالكاش
    const result = await updateStatChannels(client, db);
    expect(result).toEqual({ updated: 0, skipped: 1, failed: 0, total: 1 });
  });

  test('لا تغيير بالقيمة → لا نداء setName إطلاقاً (يحافظ على ميزانية إعادة التسمية)', async () => {
    const channel = { setName: jest.fn(async () => {}) };
    const db = { getAllStatChannels: () => [{ id: 1, guild_id: 'gA', channel_id: 'c1', stat_type: 'member_count', name_template: '{count}', last_value: 50 }], updateStatChannelLastValue: jest.fn() };
    const client = mkClient({ gA: { memberCount: 50, channels: { cache: { get: () => channel } } } });
    await updateStatChannels(client, db);
    expect(channel.setName).not.toHaveBeenCalled();
  });
});

describe('routes/admin/stat-channels — عزل السيرفرات + تحقق المدخلات', () => {
  let db, tmpPath, router, flashes, discordApi;
  function setup(channels) {
    ({ db, tmpPath } = freshTestDb());
    router = createFakeRouter(); flashes = [];
    discordApi = { getGuildChannels: jest.fn(async () => channels), getGuild: jest.fn(async () => ({ approximate_member_count: 5, premium_subscription_count: 1 })) };
    require('../dashboard/routes/admin/stat-channels')(router, { db, discordApi, setFlash: (r, t, m) => flashes.push([t, m]) });
  }
  afterEach(() => cleanupTestDb(tmpPath));

  test('قناة من سيرفر آخر ترفض ولا تُحفظ', async () => {
    setup([{ id: 'own-1' }]);
    await invoke(router, 'POST /admin/stat-channels/create', { guildId: 'gA', body: { channel_id: 'foreign-1', stat_type: 'member_count', name_template: '{count}' } });
    expect(db.getStatChannels('gA')).toHaveLength(0);
    expect(flashes[0][0]).toBe('error');
  });

  test('قناة صالحة بالسيرفر: تُحفظ', async () => {
    setup([{ id: 'own-1' }]);
    await invoke(router, 'POST /admin/stat-channels/create', { guildId: 'gA', body: { channel_id: 'own-1', stat_type: 'member_count', name_template: '👥 {count}' } });
    expect(db.getStatChannels('gA')).toHaveLength(1);
    expect(flashes[0][0]).toBe('success');
  });

  test('نوع إحصائية غير مدعوم يُرفض', async () => {
    setup([{ id: 'own-1' }]);
    await invoke(router, 'POST /admin/stat-channels/create', { guildId: 'gA', body: { channel_id: 'own-1', stat_type: 'nope', name_template: '{count}' } });
    expect(db.getStatChannels('gA')).toHaveLength(0);
  });

  test('قالب بلا {count} يُرفض (كان سيبدو ثابتاً بلا أي تحديث فعلي)', async () => {
    setup([{ id: 'own-1' }]);
    await invoke(router, 'POST /admin/stat-channels/create', { guildId: 'gA', body: { channel_id: 'own-1', stat_type: 'member_count', name_template: 'Members here' } });
    expect(db.getStatChannels('gA')).toHaveLength(0);
  });

  test('حذف من سيرفر آخر لا يؤثر', async () => {
    setup([{ id: 'own-1' }]);
    const id = db.createStatChannel('gA', 'own-1', 'member_count', '{count}', 'admin1');
    await invoke(router, 'POST /admin/stat-channels/:id/delete', { guildId: 'gB', params: { id: String(id) } });
    expect(db.getStatChannels('gA')).toHaveLength(1);
  });
});

describe('online_count — approximatePresenceCount بلا نية GuildPresences', () => {
  const fs = require('fs'), path = require('path');
  test('computeStatValue يقرأ approximatePresenceCount، وغيابه → null (لا 0 مضلّل)', () => {
    expect(computeStatValue({ approximatePresenceCount: 42 }, 'online_count')).toBe(42);
    expect(computeStatValue({ approximatePresenceCount: 0 }, 'online_count')).toBe(0);
    expect(computeStatValue({}, 'online_count')).toBeNull();
    expect(STAT_CHANNEL_TYPES).toContain('online_count');
  });
  test('الجلب مرة واحدة لكل سيرفر بالدورة حتى مع قناتين، والقيمة تصل للاسم', async () => {
    const fetch = jest.fn(async () => ({ approximatePresenceCount: 7 }));
    const ch = { setName: jest.fn(async () => {}) };
    const g = { id: 'gA', channels: { cache: { get: () => ch } } };
    const db = {
      getAllStatChannels: () => [
        { id: 1, guild_id: 'gA', channel_id: 'c1', stat_type: 'online_count', name_template: '🟢 {count}', last_value: null },
        { id: 2, guild_id: 'gA', channel_id: 'c2', stat_type: 'online_count', name_template: 'on {count}', last_value: null },
      ],
      updateStatChannelLastValue: jest.fn(),
    };
    const r = await updateStatChannels({ guilds: { cache: { get: () => g }, fetch } }, db);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith({ guild: 'gA', withCounts: true });
    expect(ch.setName).toHaveBeenCalledWith('🟢 7');
    expect(r.updated).toBe(2);
  });
  test('فشل الجلب لا يكتب اسماً ولا يوقف بقية الصفوف', async () => {
    const ch = { setName: jest.fn(async () => {}) };
    const mk = (cnt) => ({ id: 'g', memberCount: cnt, channels: { cache: { get: () => ch } } });
    const db = {
      getAllStatChannels: () => [
        { id: 1, guild_id: 'gA', channel_id: 'c1', stat_type: 'online_count', name_template: '{count}', last_value: null },
        { id: 2, guild_id: 'gB', channel_id: 'c2', stat_type: 'member_count', name_template: 'm{count}', last_value: null },
      ],
      updateStatChannelLastValue: jest.fn(),
    };
    const gs = { gA: { ...mk(1), id: 'gA' }, gB: { ...mk(5), id: 'gB' } };
    const r = await updateStatChannels({ guilds: { cache: { get: (i) => gs[i] }, fetch: async () => { throw new Error('rest down'); } } }, db);
    expect(ch.setName).toHaveBeenCalledTimes(1);
    expect(ch.setName).toHaveBeenCalledWith('m5');
    expect(r.updated).toBe(1);
  });
  test('نية GuildPresences المميّزة تبقى غير مفعّلة في index.js (حارس ثابت)', () => {
    const src = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8');
    expect(src).not.toMatch(/GatewayIntentBits\.GuildPresences/);
  });
});
