const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { createFakeRouter, invoke } = require('./helpers/fakeRouter');

const ROLE_A = '100000000000000001';
const ROLE_FOREIGN = '999999999999999999';
const CHAN_A = '200000000000000001';

describe('POST /admin/system-config/save', () => {
  let db, tmpPath, router, flashes, getConfig, discordApi;

  function setup(channelsResult) {
    ({ db, tmpPath } = freshTestDb());
    ({ getConfig } = require('../utils/configResolver'));
    router = createFakeRouter();
    flashes = [];
    discordApi = {
      getGuildRoles: jest.fn(async () => { if (channelsResult instanceof Error) throw channelsResult; return [{ id: ROLE_A, name: 'Staff' }]; }),
      getGuildChannels: jest.fn(async () => { if (channelsResult instanceof Error) throw channelsResult; return [{ id: CHAN_A, name: 'log', type: 0 }]; }),
    };
    require('../dashboard/routes/admin/system-config')(router, { db, discordApi, setFlash: (r, t, m) => flashes.push([t, m]) });
  }
  afterEach(() => cleanupTestDb(tmpPath));

  test('حفظ عادي: قيم صالحة تُحفظ ورسالة نجاح', async () => {
    setup(null);
    await invoke(router, 'POST /admin/system-config/save', {
      guildId: 'gA',
      body: { TICKET_STAFF_ROLE_ID: ROLE_A, TICKET_LOG_CHANNEL_ID: CHAN_A, ANTINUKE_ROLE_DELETE_THRESHOLD: '3' },
    });
    expect(getConfig('gA', 'TICKET_STAFF_ROLE_ID')).toBe(ROLE_A);
    expect(getConfig('gA', 'ANTINUKE_ROLE_DELETE_THRESHOLD')).toBe(3);
    expect(flashes[0][0]).toBe('success');
  });

  test('ANTINUKE_ROLE_DELETE_THRESHOLD=0 مرفوض ولا يُحفظ (كان يجعل الحماية تُفعَّل من أول حذف رتبة)', async () => {
    setup(null);
    await invoke(router, 'POST /admin/system-config/save', { guildId: 'gA', body: { ANTINUKE_ROLE_DELETE_THRESHOLD: '0' } });
    expect(getConfig('gA', 'ANTINUKE_ROLE_DELETE_THRESHOLD')).toBe(2); // القيمة الافتراضية من config.js لم تتغيّر
    expect(flashes[0][0]).toBe('error');
    expect(flashes[0][1]).toContain('ANTINUKE_ROLE_DELETE_THRESHOLD');
  });

  test('GLOBAL_RATE_LIMIT_MAX سالب مرفوض (كان يقفل كل أوامر السيرفر)', async () => {
    setup(null);
    await invoke(router, 'POST /admin/system-config/save', { guildId: 'gA', body: { GLOBAL_RATE_LIMIT_MAX: '-1' } });
    expect(getConfig('gA', 'GLOBAL_RATE_LIMIT_MAX')).toBe(8); // الافتراضي
  });

  test('DATA_RETENTION_DAYS كسري مرفوض (كان يجعل الحذف اليومي فورياً تقريباً)', async () => {
    setup(null);
    await invoke(router, 'POST /admin/system-config/save', { guildId: 'gA', body: { DATA_RETENTION_DAYS: '0.5' } });
    expect(getConfig('gA', 'DATA_RETENTION_DAYS')).toBe(0);
  });

  test('رتبة من سيرفر آخر (ليست بقائمة رتب gA) مرفوضة ولا تُحفظ', async () => {
    setup(null);
    await invoke(router, 'POST /admin/system-config/save', { guildId: 'gA', body: { TICKET_STAFF_ROLE_ID: ROLE_FOREIGN } });
    expect(getConfig('gA', 'TICKET_STAFF_ROLE_ID')).toBe('');
    expect(flashes[0][0]).toBe('error');
  });

  test('قيمة مرفوضة لا تمسح تخصيصاً سابقاً صالحاً لنفس المفتاح (وليس فقط "تبقى بالافتراضي")', async () => {
    setup(null);
    await invoke(router, 'POST /admin/system-config/save', { guildId: 'gA', body: { ANTINUKE_ROLE_DELETE_THRESHOLD: '5' } });
    expect(getConfig('gA', 'ANTINUKE_ROLE_DELETE_THRESHOLD')).toBe(5);
    await invoke(router, 'POST /admin/system-config/save', { guildId: 'gA', body: { ANTINUKE_ROLE_DELETE_THRESHOLD: '0' } });
    expect(getConfig('gA', 'ANTINUKE_ROLE_DELETE_THRESHOLD')).toBe(5);
  });

  test('حقل صالح واحد يُحفظ حتى لو حقل آخر بنفس الطلب مرفوض (لا يمنع البقية)', async () => {
    setup(null);
    await invoke(router, 'POST /admin/system-config/save', { guildId: 'gA', body: { TICKET_STAFF_ROLE_ID: ROLE_A, ANTINUKE_ROLE_DELETE_THRESHOLD: '0' } });
    expect(getConfig('gA', 'TICKET_STAFF_ROLE_ID')).toBe(ROLE_A);
    expect(getConfig('gA', 'ANTINUKE_ROLE_DELETE_THRESHOLD')).toBe(2);
  });

  test('فشل جلب رتب/رومات السيرفر (API معطّل): لا يقفل الحفظ — قيمة بشكل صحيح تُقبل', async () => {
    setup(new Error('Discord 500'));
    await invoke(router, 'POST /admin/system-config/save', { guildId: 'gA', body: { TICKET_STAFF_ROLE_ID: ROLE_A } });
    expect(getConfig('gA', 'TICKET_STAFF_ROLE_ID')).toBe(ROLE_A);
    expect(flashes[0][0]).toBe('success');
  });

  test('عزل السيرفرات: حفظ سيرفر B لا يمس تخصيصات سيرفر A', async () => {
    setup(null);
    await invoke(router, 'POST /admin/system-config/save', { guildId: 'gA', body: { TICKET_STAFF_ROLE_ID: ROLE_A } });
    await invoke(router, 'POST /admin/system-config/save', { guildId: 'gB', body: { TICKET_STAFF_ROLE_ID: ROLE_FOREIGN } });
    expect(getConfig('gA', 'TICKET_STAFF_ROLE_ID')).toBe(ROLE_A);
    expect(getConfig('gB', 'TICKET_STAFF_ROLE_ID')).toBe('');
  });

  test('reset endpoint: يرجع القيمة للافتراضي (سلوك موجود، غير متأثر بالتحقق الجديد)', async () => {
    setup(null);
    await invoke(router, 'POST /admin/system-config/save', { guildId: 'gA', body: { TICKET_STAFF_ROLE_ID: ROLE_A } });
    await invoke(router, 'POST /admin/system-config/:key/reset', { guildId: 'gA', params: { key: 'TICKET_STAFF_ROLE_ID' } });
    expect(getConfig('gA', 'TICKET_STAFF_ROLE_ID')).toBe('');
  });
});
