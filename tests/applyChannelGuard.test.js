const { isChannelInGuild } = require('../dashboard/services/guildChannelGuard');
const { createFakeRouter, invoke } = require('./helpers/fakeRouter');
const TEST_RESULTS_CHANNEL = '900000000000000001';
const TEST_REVIEW_CHANNEL = '900000000000000002';
const applyConfig = require('../utils/applyConfig');
applyConfig.PublicResultsChannelId = TEST_RESULTS_CHANNEL;
const { Types } = applyConfig;
Types.edara.ChannelLog = TEST_REVIEW_CHANNEL;
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const FOREIGN_CHANNELS = [{ id: '111' }, { id: '222' }]; // قنوات سيرفر مستهدف لا تحوي القناة الثابتة
const OWN_HOME_CHANNELS = [{ id: '111' }, { id: TEST_RESULTS_CHANNEL }];

describe('guildChannelGuard.isChannelInGuild', () => {
  const api = (channels) => ({ getGuildChannels: jest.fn(async () => channels) });
  test('قناة ضمن السيرفر → true (مع اختلاف النوع رقم/نص)', async () => {
    expect(await isChannelInGuild(api([{ id: '123' }]), 'g', '123')).toBe(true);
    expect(await isChannelInGuild(api([{ id: 123 }]), 'g', '123')).toBe(true);
  });
  test('قناة من سيرفر آخر → false', async () => {
    expect(await isChannelInGuild(api(FOREIGN_CHANNELS), 'g', '999')).toBe(false);
  });
  test('مدخلات ناقصة → false بدون أي نداء API', async () => {
    const a = api(OWN_HOME_CHANNELS);
    expect(await isChannelInGuild(a, '', '1')).toBe(false);
    expect(await isChannelInGuild(a, 'g', '')).toBe(false);
    expect(await isChannelInGuild(a, 'g', undefined)).toBe(false);
    expect(a.getGuildChannels).not.toHaveBeenCalled();
  });
  test('استجابة غير مصفوفة → false (fail-closed)', async () => {
    expect(await isChannelInGuild(api(null), 'g', '1')).toBe(false);
  });
  test('فشل ديسكورد يُمرَّر للمستدعي (لا نفترض "ربما تنتمي")', async () => {
    const bad = { getGuildChannels: jest.fn(async () => { throw new Error('Discord 403'); }) };
    await expect(isChannelInGuild(bad, 'g', '1')).rejects.toThrow('Discord 403');
  });
});

describe('routes/admin/applications — publish & toggle لا يرسلان لقناة ليست لهذا السيرفر', () => {
  function setup(channels) {
    const router = createFakeRouter();
    const db = {
      getUnpublishedAcceptedApplications: jest.fn(() => [{ id: 1, user_id: 'u1' }, { id: 2, user_id: 'u2' }]),
      claimUnpublishedAcceptedApplications: jest.fn(() => [{ id: 1, user_id: 'u1' }, { id: 2, user_id: 'u2' }]),
      releaseApplicationsClaim: jest.fn(), addActivityFeedEntry: jest.fn(),
      setApplyOpen: jest.fn(), getApplySettings: jest.fn(() => ({})), addNotification: jest.fn(),
    };
    const discordApi = {
      getGuildChannels: jest.fn(async () => { if (channels instanceof Error) throw channels; return channels; }),
      sendChannelMessage: jest.fn(async () => ({ id: 'm' })), editChannelMessage: jest.fn(),
    };
    const flashes = [];
    const ctx = { db, discordApi, broadcast: jest.fn(), setFlash: (req, type, msg) => flashes.push([type, msg]), Types };
    require('../dashboard/routes/admin/applications')(router, ctx);
    return { router, db, discordApi, flashes };
  }

  test('publish من سيرفر B: لا إرسال، لا @everyone، لا وسم "منشور"', async () => {
    const t = setup(FOREIGN_CHANNELS);
    const { res } = await invoke(t.router, 'POST /admin/applications/publish', { guildId: 'guild-B' });
    expect(t.discordApi.getGuildChannels).toHaveBeenCalledWith('guild-B');
    expect(t.discordApi.sendChannelMessage).not.toHaveBeenCalled();
    expect(t.db.claimUnpublishedAcceptedApplications).not.toHaveBeenCalled(); // قناة خاطئة ما تغيّر أي حالة
    expect(t.flashes[0][0]).toBe('error');
    expect(res.redirectedTo).toBe('/admin/applications');
  });

  test('publish من السيرفر صاحب القناة: يرسل مرة واحدة ويسجّل النشر (السلوك الأصلي محفوظ)', async () => {
    const t = setup(OWN_HOME_CHANNELS);
    await invoke(t.router, 'POST /admin/applications/publish', { guildId: 'guild-A' });
    expect(t.discordApi.sendChannelMessage).toHaveBeenCalledTimes(1);
    expect(t.discordApi.sendChannelMessage.mock.calls[0][0]).toBe(TEST_RESULTS_CHANNEL);
    expect(t.db.claimUnpublishedAcceptedApplications).toHaveBeenCalledWith('guild-A');
    expect(t.db.releaseApplicationsClaim).not.toHaveBeenCalled();
    expect(t.flashes[0][0]).toBe('success');
  });

  test('publish: فشل جلب القنوات → لا إرسال، ورسالة خطأ برمز مرجعي', async () => {
    const t = setup(new Error('Discord 500'));
    await invoke(t.router, 'POST /admin/applications/publish', { guildId: 'guild-A' });
    expect(t.discordApi.sendChannelMessage).not.toHaveBeenCalled();
    expect(t.flashes[0][0]).toBe('error');
    expect(t.flashes[0][1]).toMatch(/errors\.500\.errorId: [0-9a-f]{8}/);
  });

  test('toggle open من سيرفر B: لا إعلان بالقناة الثابتة، لكن الحالة تُحدَّث', async () => {
    const t = setup(FOREIGN_CHANNELS);
    await invoke(t.router, 'POST /admin/applications/toggle', { guildId: 'guild-B', body: { state: 'open' } });
    expect(t.db.setApplyOpen).toHaveBeenCalledWith('guild-B', true);
    expect(t.discordApi.sendChannelMessage).not.toHaveBeenCalled();
  });

  test('toggle open من السيرفر صاحب القناة: الإعلان يُرسل كما كان', async () => {
    const t = setup(OWN_HOME_CHANNELS);
    await invoke(t.router, 'POST /admin/applications/toggle', { guildId: 'guild-A', body: { state: 'open' } });
    expect(t.discordApi.sendChannelMessage).toHaveBeenCalledTimes(1);
  });
});

describe('applyService.submitWebApplication — رسالة المراجعة (إجابات المتقدم) لا تُرسل لقناة سيرفر آخر', () => {
  let db, tmpPath, discordApi, submitWebApplication;
  const typeKey = Object.keys(Types)[0];
  const user = { id: '555555555555555555', username: 'applicant', avatar: 'https://cdn.example/a.png' };

  function load(channels) {
    ({ db, tmpPath } = freshTestDb());
    discordApi = {
      getGuildChannels: jest.fn(async () => channels),
      sendChannelMessage: jest.fn(async () => ({ id: 'msg-1' })),
      sendDM: jest.fn(async () => ({})),
    };
    require('../utils/applyConfig').Types[typeKey].ChannelLog = TEST_REVIEW_CHANNEL;
    jest.doMock('../dashboard/services/discordApi', () => discordApi);
    jest.doMock('../dashboard/config/env', () => ({}));
    jest.doMock('../utils/achievements', () => ({ grantEventAchievement: async () => {} }));
    ({ submitWebApplication } = require('../dashboard/services/applyService'));
  }
  afterEach(() => cleanupTestDb(tmpPath));

  test('متقدم بسيرفر B: الطلب يُحفظ بسيرفر B، ولا شيء يُرسل لقناة المراجعة الثابتة', async () => {
    load(FOREIGN_CHANNELS);
    const id = await submitWebApplication('guild-B', user, typeKey, {});
    expect(id).toBeGreaterThan(0);
    expect(discordApi.getGuildChannels).toHaveBeenCalledWith('guild-B');
    expect(discordApi.sendChannelMessage).not.toHaveBeenCalled();
    const app = db.getApplication ? db.getApplication(id, 'guild-B') : null;
    if (app) expect(app.guild_id).toBe('guild-B');
  });

  test('متقدم بسيرفر يملك قناة المراجعة: الإرسال يعمل وتُحفظ رسالة المراجعة (السلوك الأصلي)', async () => {
    load([{ id: String(Types[typeKey].ChannelLog) }]);
    await submitWebApplication('guild-A', user, typeKey, {});
    expect(discordApi.sendChannelMessage).toHaveBeenCalledTimes(1);
    expect(discordApi.sendChannelMessage.mock.calls[0][0]).toBe(Types[typeKey].ChannelLog);
  });

  test('فشل جلب القنوات لا يُسقط التقديم (الطلب محفوظ، وفشل الإرسال مسجَّل فقط)', async () => {
    load([]);
    discordApi.getGuildChannels = jest.fn(async () => { throw new Error('boom'); });
    await expect(submitWebApplication('guild-A', user, typeKey, {})).resolves.toBeGreaterThan(0);
    expect(discordApi.sendChannelMessage).not.toHaveBeenCalled();
  });
});
