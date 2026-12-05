const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { createFakeRouter, invoke } = require('./helpers/fakeRouter');

describe('GET /admin — setup completion', () => {
  let db, tmpPath, router;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    router = createFakeRouter();
    const ctx = {
      db, discordApi: {}, broadcast: () => {}, setFlash: () => {}, Types: {}, applyService: {},
      resolveWelcomeLeaveSettings: () => ({}), refreshAutoResponseCache: () => {}, env: {},
      fs: require('fs'), path: require('path'), csrfProtection: (req, res, next) => next(), adminActionLimiter: (req, res, next) => next(),
    };
    require('../dashboard/routes/admin/overview')(router, ctx);
  });
  afterEach(() => cleanupTestDb(tmpPath));

  test('سيرفر جديد بلا أي تخصيص: نسبة أقل من 100 وقائمة بالناقص', async () => {
    const { res } = await invoke(router, 'GET /admin', { guildId: 'guild-new' });
    expect(res.rendered.view).toBe('admin/dashboard');
    expect(res.rendered.data.setup.percent).toBeLessThan(100);
    expect(res.rendered.data.setup.missing.length).toBeGreaterThan(0);
  });

  test('عزل السيرفرات: تخصيص سيرفر A لا يغيّر نسبة سيرفر B', async () => {
    db.setConfigOverride('guild-A', 'TICKET_CATEGORY_ID', 'c1');
    db.setConfigOverride('guild-A', 'MODERATION_ROLE_IDS', ['r1']);
    db.setConfigOverride('guild-A', 'ALLOWED_ADMIN_ROLE_IDS', ['r2']);
    db.setConfigOverride('guild-A', 'SUGGESTIONS_CHANNEL_ID', 'c2');
    db.setConfigOverride('guild-A', 'APPLICATION_REVIEWER_ROLE_ID', 'r3');
    const a = await invoke(router, 'GET /admin', { guildId: 'guild-A' });
    const b = await invoke(router, 'GET /admin', { guildId: 'guild-B' });
    expect(a.res.rendered.data.setup.percent).toBe(83);
    expect(a.res.rendered.data.setup.missing).toEqual(['branding']);
    expect(b.res.rendered.data.setup.percent).toBeLessThan(83);
  });

  test('سيرفر مكتمل الإعداد بالكامل (شامل البراندنج): 100%', async () => {
    for (const [k, v] of [
      ['TICKET_CATEGORY_ID', 'c1'], ['MODERATION_ROLE_IDS', ['r1']], ['ALLOWED_ADMIN_ROLE_IDS', ['r2']],
      ['SUGGESTIONS_CHANNEL_ID', 'c2'], ['APPLICATION_REVIEWER_ROLE_ID', 'r3'],
    ]) db.setConfigOverride('guild-full', k, v);
    db.setGuildBotProfile('guild-full', 'guild_name', 'My Bot', 'admin-1');
    const { res } = await invoke(router, 'GET /admin', { guildId: 'guild-full' });
    expect(res.rendered.data.setup.percent).toBe(100);
    expect(res.rendered.data.setup.missing).toHaveLength(0);
  });

  test('العدادات الأخرى بالصفحة تبقى مقيّدة بالسيرفر كما كانت (لا تغيير غير مقصود)', async () => {
    const { res } = await invoke(router, 'GET /admin', { guildId: 'guild-new' });
    expect(res.rendered.data).toEqual(expect.objectContaining({
      leaderboardCount: 0, pendingCount: 0, blacklistCount: 0, absenceCount: 0,
    }));
  });
});
