const { startTestApp } = require('./helpers/testApp');

function fakeDiscordApi() {
  return {
    listGuildEmojis: jest.fn().mockResolvedValue([]),
    listGuildStickers: jest.fn().mockResolvedValue([]),
    createGuildEmoji: jest.fn().mockResolvedValue({ id: 'emoji1' }),
    deleteGuildEmoji: jest.fn().mockResolvedValue(true),
  };
}

describe('POST /admin/emojis/add — تحصين SSRF على المسار الحقيقي', () => {
  let app, discordApi, setFlash;

  beforeEach(async () => {
    discordApi = fakeDiscordApi();
    setFlash = jest.fn();
    const ctx = { discordApi, setFlash };
    const route = require('../dashboard/routes/admin/voice-notes-emojis');
    app = await startTestApp(route, ctx, { guildId: 'guildA' });
  });

  afterEach(async () => {
    await app.close();
  });

  test('يرفض رابط صورة يشير لعنوان شبكة داخلي (IP حرفي) ولا يتصل بأي شيء ولا يستدعي createGuildEmoji', async () => {
    const res = await fetch(`${app.baseUrl}/admin/emojis/add`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ name: 'evil', image_url: 'http://169.254.169.254/latest/meta-data/' }),
    });

    expect(res.status).toBe(302);
    expect(discordApi.createGuildEmoji).not.toHaveBeenCalled();
    expect(setFlash).toHaveBeenCalledWith(
      expect.anything(),
      'error',
      expect.stringContaining('fetchError.blockedHost'),
    );
  });

  test('يرفض رابط صورة يشير إلى 127.0.0.1 (loopback) بنفس الطريقة', async () => {
    const res = await fetch(`${app.baseUrl}/admin/emojis/add`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ name: 'evil2', image_url: 'http://127.0.0.1:9999/steal' }),
    });

    expect(res.status).toBe(302);
    expect(discordApi.createGuildEmoji).not.toHaveBeenCalled();
    expect(setFlash).toHaveBeenCalledWith(
      expect.anything(),
      'error',
      expect.stringContaining('fetchError.blockedHost'),
    );
  });

  test('رابط بروتوكول غير مسموح (file://) يُرفض بنفس رسالة الخطأ العامة، لا اتصال إطلاقاً', async () => {
    const res = await fetch(`${app.baseUrl}/admin/emojis/add`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ name: 'evil3', image_url: 'file:///etc/passwd' }),
    });

    expect(res.status).toBe(302);
    expect(discordApi.createGuildEmoji).not.toHaveBeenCalled();
  });

  test('مسار النجاح: رابط صورة صالح (fetchRemoteImage محاكاة فقط — لا عنوان عام متاح بالسندبوكس) يمرّر buffer/contentType الصحيحين لـ createGuildEmoji', async () => {
    jest.resetModules();
    const fakeBuffer = Buffer.from('fake-png-bytes');
    jest.doMock('../utils/safeFetch', () => ({
      fetchRemoteImage: jest.fn().mockResolvedValue({ buffer: fakeBuffer, contentType: 'image/png' }),
    }));

    const freshStartTestApp = require('./helpers/testApp').startTestApp;
    const freshRoute = require('../dashboard/routes/admin/voice-notes-emojis');
    const freshDiscordApi = fakeDiscordApi();
    const freshSetFlash = jest.fn();
    const freshApp = await freshStartTestApp(freshRoute, { discordApi: freshDiscordApi, setFlash: freshSetFlash }, { guildId: 'guildA' });

    try {
      const res = await fetch(`${freshApp.baseUrl}/admin/emojis/add`, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ name: 'good_emoji', image_url: 'https://example.com/real.png' }),
      });

      expect(res.status).toBe(302);
      expect(freshDiscordApi.createGuildEmoji).toHaveBeenCalledWith(
        'guildA',
        'good_emoji',
        `data:image/png;base64,${fakeBuffer.toString('base64')}`,
      );
    } finally {
      await freshApp.close();
      jest.dontMock('../utils/safeFetch');
      jest.resetModules();
    }
  });
});
