const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

function fakeDiscordApi() {
  return {
    getMyBotUser: jest.fn().mockResolvedValue({ id: 'bot1', username: 'Lyrix' }),
    getGuildChannels: jest.fn().mockResolvedValue([]),
    createGuildChannel: jest.fn().mockResolvedValue({ id: 'chan1' }),
    getGuild: jest.fn().mockResolvedValue({ id: 'guildA', name: 'Test Guild' }),
    sendChannelMessage: jest.fn().mockResolvedValue({ id: 'msg1' }),
  };
}

describe('POST /admin/bot-profile/request — تحصين SSRF على أخطر مسار صورة بالمشروع', () => {
  let db, tmpPath, app, discordApi, setFlash;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    require('../utils/config').OWNER_IDS = ['500000000000000001'];
    discordApi = fakeDiscordApi();
    setFlash = jest.fn();
    const ctx = { db, discordApi, setFlash, csrfProtection: (req, res, next) => next(), adminActionLimiter: (req, res, next) => next() };
    const route = require('../dashboard/routes/admin/bot-profile');
    app = await startTestApp(route, ctx, { guildId: 'guildA' });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('رابط أفتار يشير لعنوان شبكة داخلي (metadata سحابية) يُرفض قبل إنشاء أي تذكرة/روم فعلي', async () => {
    const res = await fetch(`${app.baseUrl}/admin/bot-profile/request`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ field: 'guild_avatar', image_url: 'http://169.254.169.254/latest/meta-data/iam/security-credentials/' }),
    });

    expect(res.status).toBe(302);
    expect(discordApi.createGuildChannel).not.toHaveBeenCalled();
    expect(discordApi.sendChannelMessage).not.toHaveBeenCalled();
    expect(setFlash).toHaveBeenCalledWith(
      expect.anything(),
      'error',
      expect.stringContaining('عنوان شبكة داخلي'),
    );
  });

  test('رابط بانر يشير إلى loopback (127.0.0.1) يُرفض بنفس الطريقة', async () => {
    const res = await fetch(`${app.baseUrl}/admin/bot-profile/request`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ field: 'guild_banner', image_url: 'http://127.0.0.1:6379/' }), // مثلاً Redis محلي
    });

    expect(res.status).toBe(302);
    expect(discordApi.createGuildChannel).not.toHaveBeenCalled();
    expect(setFlash).toHaveBeenCalledWith(
      expect.anything(),
      'error',
      expect.stringContaining('عنوان شبكة داخلي'),
    );
  });

  test('حقول نصية عادية (مثل guild_name) غير متأثرة إطلاقاً بمنطق SSRF (لا تمر بـ safeFetch أصلاً)', async () => {
    const res = await fetch(`${app.baseUrl}/admin/bot-profile/request`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ field: 'guild_name', value: 'اسم عرض جديد' }),
    });

    expect(res.status).toBe(302);
    expect(discordApi.createGuildChannel).toHaveBeenCalledTimes(1); // مسار عادي بلا صورة -> يكمل لإنشاء التذكرة فعلاً
    expect(setFlash).toHaveBeenCalledWith(expect.anything(), 'success', expect.any(String));
  });
});
