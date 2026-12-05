const path = require('path');
const { logError } = require('../dashboard/services/errorTracking');
const { logError: botLogError } = require('../utils/errorTracking');
const { createFakeRouter, invoke } = require('./helpers/fakeRouter');

let errSpy;
beforeEach(() => { errSpy = jest.spyOn(console, 'error'); errSpy.mockImplementation(() => {}); });
afterEach(() => { errSpy.mockRestore(); });

const HEX8 = /[0-9a-f]{8}/;
const loggedId = () => {
  const line = errSpy.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith('[ERR-'));
  return line ? /\[ERR-([0-9a-f]{8})\]/.exec(line)[1] : null;
};

describe('errorTracking (لوحة + بوت)', () => {
  test.each([['dashboard', logError], ['bot', botLogError]])('%s: رمز 8 hex فريد يُطبع بالسجل مع السياق', (name, fn) => {
    const a = fn('Ctx', new Error('x'), { guildId: 'g1' });
    const b = fn('Ctx', new Error('x'));
    expect(a).toMatch(HEX8);
    expect(a).not.toBe(b);
    expect(String(errSpy.mock.calls[0][0])).toContain('[Ctx]');
    expect(String(errSpy.mock.calls[0][0])).toContain('"guildId":"g1"');
  });
  test('يتحمّل رمياً لا يحمل Error (نص/undefined)', () => {
    expect(() => logError('Ctx', 'plain string')).not.toThrow();
    expect(() => logError('Ctx', undefined)).not.toThrow();
  });
});

describe('AutoMod — كان بلا سجل خادم أو رمز', () => {
  function setup(apiImpl) {
    const router = createFakeRouter();
    const flashes = [];
    const discordApi = {
      listAutoModRules: jest.fn(async () => { if (apiImpl) throw apiImpl; return []; }),
      createAutoModRule: jest.fn(async () => { throw apiImpl; }),
      updateAutoModRule: jest.fn(async () => { throw apiImpl; }),
      deleteAutoModRule: jest.fn(async () => { throw apiImpl; }),
    };
    require('../dashboard/routes/admin/automod')(router, { db: {}, discordApi, broadcast: jest.fn(), setFlash: (r, t, m) => flashes.push([t, m]), Types: {} });
    return { router, flashes, discordApi };
  }
  const err = new Error('Discord API GET /x → 403: Missing Permissions');

  test('GET: فشل ديسكورد يُسجَّل ويظهر بالصفحة مع نفس الرمز', async () => {
    const t = setup(err);
    const { res } = await invoke(t.router, 'GET /admin/automod', { guildId: 'gA' });
    const id = loggedId();
    expect(id).toMatch(HEX8);
    expect(res.rendered.data.apiError).toContain(id);
    expect(res.rendered.data.apiError).toContain('Missing Permissions'); // الرسالة التشغيلية محفوظة
  });

  test('toggle JSON: فشل يرجع 500 مع errorId مطابق لسطر السجل (وحقل error القديم محفوظ)', async () => {
    const t = setup(err);
    const { res } = await invoke(t.router, 'POST /admin/automod/:ruleId/toggle', { guildId: 'gA', params: { ruleId: '1' }, body: { enabled: 'true' } });
    expect(res.statusCode).toBe(500);
    expect(res.body.ok).toBe(false);
    expect(res.body.error).toContain('Missing Permissions');
    expect(res.body.errorId).toBe(loggedId());
  });

  test('delete: كان يبلع الخطأ بصمت — الآن يسجّل ويعرض الرمز بالفلاش', async () => {
    const t = setup(err);
    await invoke(t.router, 'POST /admin/automod/:ruleId/delete', { guildId: 'gA', params: { ruleId: '1' } });
    expect(t.discordApi.deleteAutoModRule).toHaveBeenCalledTimes(1); // المسار الحقيقي وصل لاستدعاء ديسكورد (لا فشل عرَضي)
    expect(t.flashes[0][0]).toBe('error');
    expect(t.flashes[0][1]).toContain(loggedId());
  });
});

describe('الإيموجي/الستيكر — كانت بلا سجل خادم', () => {
  function setup(discordApi) {
    const router = createFakeRouter();
    const flashes = [];
    require('../dashboard/routes/admin/voice-notes-emojis')(router, { db: {}, discordApi, broadcast: jest.fn(), setFlash: (r, t, m) => flashes.push([t, m]), Types: {} });
    return { router, flashes };
  }
  test('حذف إيموجي فاشل: رمز بالفلاش = رمز السجل، والسبب التشغيلي محفوظ (اختبارات قديمة تعتمد عليه)', async () => {
    const t = setup({ deleteGuildEmoji: async () => { throw new Error('Unknown Emoji'); } });
    await invoke(t.router, 'POST /admin/emojis/:id/remove', { guildId: 'gA', params: { id: '55' } });
    expect(t.flashes[0][1]).toContain(loggedId());
    expect(t.flashes[0][1]).toContain('Unknown Emoji');
  });
  test('حذف ستيكر فاشل', async () => {
    const t = setup({ deleteGuildSticker: async () => { throw new Error('Unknown Sticker'); } });
    await invoke(t.router, 'POST /admin/stickers/:id/remove', { guildId: 'gA', params: { id: '55' } });
    expect(t.flashes[0][1]).toContain(loggedId());
  });
  test('نجاح الحذف لا يسجّل أي خطأ', async () => {
    const t = setup({ deleteGuildEmoji: async () => {} });
    await invoke(t.router, 'POST /admin/emojis/:id/remove', { guildId: 'gA', params: { id: '55' } });
    expect(t.flashes[0][0]).toBe('success');
    expect(loggedId()).toBeNull();
  });
});

describe('integration-health — Express 4 لا يلتقط رفض الـ async handler (كان يعلّق الطلب/يسقط العملية)', () => {
  function setup(fns) {
    jest.doMock('../utils/rssRelay', () => ({ checkSingleRssFeed: fns.rss }));
    jest.doMock('../utils/streamWatcher', () => ({ checkSingleStreamWatcher: fns.stream }));
    jest.doMock('../utils/webhookRelay', () => ({ sendTestWebhook: fns.webhook }));
    const router = createFakeRouter();
    const one = [{ id: 1, guild_id: 'gA' }];
    const db = { getGuildRssFeeds: () => one, getGuildStreamWatchers: () => one, getWebhookRelays: () => one };
    require('../dashboard/routes/admin/integration-health')(router, { db });
    return router;
  }
  test('helper يرمي → 500 JSON مع errorId (بدل رفض غير ملتقط)', async () => {
    const boom = async () => { throw new Error('SQLITE_BUSY'); };
    const router = setup({ rss: boom, stream: boom, webhook: boom });
    for (const key of ['POST /admin/integrations-health/rss/:id/retry', 'POST /admin/integrations-health/stream/:id/retry', 'POST /admin/integrations-health/webhook/:id/test']) {
      errSpy.mock.calls.length = 0;
      const { res } = await invoke(router, key, { guildId: 'gA', params: { id: '1' } });
      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ ok: false, error: 'internal_error', errorId: loggedId() });
    }
  });
});
