const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('database.js — صحة التكاملات (RSS/Stream Watchers/Webhooks)', () => {
  let db;
  let tmpPath;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
  });

  afterEach(() => {
    cleanupTestDb(tmpPath);
  });

  test('recordRssFeedCheck ينجح: يصفّر الفشل المتتالي ويحدّث آخر نجاح', () => {
    db.addRssFeed('g1', 'https://example.com/feed.xml', 'c1', 'Test');
    const feed = db.getGuildRssFeeds('g1')[0];

    db.recordRssFeedCheck(feed.id, { success: false, error: 'HTTP 500' });
    db.recordRssFeedCheck(feed.id, { success: false, error: 'HTTP 500' });
    db.recordRssFeedCheck(feed.id, { success: true });

    const updated = db.getGuildRssFeeds('g1')[0];
    expect(updated.consecutive_failures).toBe(0);
    expect(updated.last_success_at).not.toBeNull();
    expect(updated.total_checks).toBe(3);
    expect(updated.total_failures).toBe(2);
  });

  test('recordRssFeedCheck فشل: يراكم consecutive_failures ويسجّل last_error', () => {
    db.addRssFeed('g1', 'https://example.com/feed.xml', 'c1', 'Test');
    const feed = db.getGuildRssFeeds('g1')[0];

    db.recordRssFeedCheck(feed.id, { success: false, error: 'HTTP 500' });
    db.recordRssFeedCheck(feed.id, { success: false, error: 'ETIMEDOUT' });

    const updated = db.getGuildRssFeeds('g1')[0];
    expect(updated.consecutive_failures).toBe(2);
    expect(updated.last_error).toBe('ETIMEDOUT'); // آخر خطأ فقط، مو الأول
  });

  test('recordStreamWatcherCheck يتبع نفس منطق RSS بالضبط', () => {
    db.addStreamWatcher('g1', 'twitch', 'somechannel', 'c2', null, null);
    const watcher = db.getGuildStreamWatchers('g1')[0];

    db.recordStreamWatcherCheck(watcher.id, { success: false, error: 'Twitch API failed: 503' });
    let updated = db.getGuildStreamWatchers('g1')[0];
    expect(updated.consecutive_failures).toBe(1);

    db.recordStreamWatcherCheck(watcher.id, { success: true });
    updated = db.getGuildStreamWatchers('g1')[0];
    expect(updated.consecutive_failures).toBe(0);
    expect(updated.last_success_at).not.toBeNull();
  });

  test('recordWebhookRelayAttempt يتبع نفس منطق RSS بالضبط', () => {
    db.addWebhookRelay('g1', 'https://hooks.example.org/abc', ['ticket'], 'Hook');
    const relay = db.getWebhookRelays('g1')[0];

    db.recordWebhookRelayAttempt(relay.id, { success: false, error: 'ECONNREFUSED' });
    let updated = db.getWebhookRelays('g1')[0];
    expect(updated.consecutive_failures).toBe(1);
    expect(updated.last_error).toBe('ECONNREFUSED');

    db.recordWebhookRelayAttempt(relay.id, { success: true });
    updated = db.getWebhookRelays('g1')[0];
    expect(updated.consecutive_failures).toBe(0);
  });

  test('recordRssFeedCheck يقصّ رسائل الخطأ الطويلة جداً (500 حرف)', () => {
    db.addRssFeed('g1', 'https://example.com/feed.xml', 'c1', 'Test');
    const feed = db.getGuildRssFeeds('g1')[0];
    const longError = 'x'.repeat(5000);

    db.recordRssFeedCheck(feed.id, { success: false, error: longError });
    const updated = db.getGuildRssFeeds('g1')[0];
    expect(updated.last_error.length).toBeLessThanOrEqual(500);
  });

  describe('getGuildIntegrationsHealth — عزل السيرفرات وإخفاء الأسرار', () => {
    test('لا يُرجع أي بيانات من سيرفر ثاني', () => {
      db.addRssFeed('g1', 'https://a.example/feed.xml', 'c1', null);
      db.addRssFeed('g2', 'https://b.example/feed.xml', 'c1', null);
      db.addStreamWatcher('g1', 'twitch', 'chan1', 'c1', null, null);
      db.addWebhookRelay('g2', 'https://hooks.example.org/secret-token-xyz', [], null);

      const g1Health = db.getGuildIntegrationsHealth('g1');
      expect(g1Health.rss).toHaveLength(1);
      expect(g1Health.rss[0].guild_id).toBe('g1');
      expect(g1Health.streams).toHaveLength(1);
      expect(g1Health.webhooks).toHaveLength(0); // الويبهوك ملك g2 فقط

      const g2Health = db.getGuildIntegrationsHealth('g2');
      expect(g2Health.rss).toHaveLength(1);
      expect(g2Health.rss[0].guild_id).toBe('g2');
      expect(g2Health.streams).toHaveLength(0);
      expect(g2Health.webhooks).toHaveLength(1);
    });

    test('لا يكشف رابط الويبهوك الخام إطلاقاً — فقط اسم المضيف', () => {
      db.addWebhookRelay('g1', 'https://hooks.example.org/very-secret-token-abc123', [], 'My Hook');
      const health = db.getGuildIntegrationsHealth('g1');

      expect(health.webhooks[0].detail).toBe('hooks.example.org');
      expect(health.webhooks[0].detail).not.toContain('very-secret-token-abc123');
    });
  });

  describe('getFleetIntegrationsHealthSummary — نظرة الأونر العالمية', () => {
    test('يجمع أعداد كل سيرفر بدون تسريب تفاصيل خاصة', () => {
      db.addRssFeed('g1', 'https://a.example/feed.xml', 'c1', null);
      db.addRssFeed('g1', 'https://a2.example/feed.xml', 'c1', null);
      db.addStreamWatcher('g2', 'twitch', 'chan1', 'c1', null, null);
      db.addWebhookRelay('g2', 'https://hooks.example.org/x', [], null);

      const feed1 = db.getGuildRssFeeds('g1')[0];
      db.recordRssFeedCheck(feed1.id, { success: false, error: 'HTTP 500' });
      db.recordRssFeedCheck(feed1.id, { success: false, error: 'HTTP 500' });
      db.recordRssFeedCheck(feed1.id, { success: false, error: 'HTTP 500' });

      const summary = db.getFleetIntegrationsHealthSummary();
      const g1 = summary.find(s => s.guild_id === 'g1');
      const g2 = summary.find(s => s.guild_id === 'g2');

      expect(g1.rss).toBe(2);
      expect(g1.rssFailing).toBe(1); // فقط الفيد اللي وصل 3 فشل متتالي
      expect(g2.streams).toBe(1);
      expect(g2.webhooks).toBe(1);

      const serialized = JSON.stringify(summary);
      expect(serialized).not.toContain('hooks.example.org');
      expect(serialized).not.toContain('chan1');
    });

    test('لا يظهر لا شيء لو ما فيه أي تكامل بأي سيرفر', () => {
      expect(db.getFleetIntegrationsHealthSummary()).toEqual([]);
    });
  });
});
