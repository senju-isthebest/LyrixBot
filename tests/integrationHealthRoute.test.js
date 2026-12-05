const http = require('http');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('لوحة التحكم /admin/integrations-health — مسارات إعادة المحاولة الحقيقية', () => {
  let db, tmpPath, app, fixtureServer, fixturePort, fixtureStatus, fixtureBody;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());

    fixtureStatus = 200;
    fixtureBody = '<?xml version="1.0"?><rss><channel><item><guid>a</guid><title>A</title></item></channel></rss>';
    fixtureServer = http.createServer((req, res) => {
      res.writeHead(fixtureStatus);
      res.end(fixtureBody);
    });
    await new Promise((resolve) => fixtureServer.listen(0, resolve));
    fixturePort = fixtureServer.address().port;

    const route = require('../dashboard/routes/admin/integration-health');
    app = await startTestApp(route, { db }, { guildId: 'guildA' });
  });

  afterEach(async () => {
    await app.close();
    await new Promise((resolve) => fixtureServer.close(resolve));
    cleanupTestDb(tmpPath);
  });

  describe('POST /rss/:id/retry', () => {
    test('يفحص فيد حقيقي وينجح، ويحدّث جدول صحة التكاملات', async () => {
      db.addRssFeed('guildA', `http://127.0.0.1:${fixturePort}/feed.xml`, 'c1', 'Test');
      const feed = db.getGuildRssFeeds('guildA')[0];

      const res = await fetch(`${app.baseUrl}/admin/integrations-health/rss/${feed.id}/retry`, { method: 'POST' });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(db.getGuildRssFeeds('guildA')[0].last_checked_at).not.toBeNull();
    });

    test('يسجّل فشل HTTP بشكل صحيح', async () => {
      fixtureStatus = 503;
      db.addRssFeed('guildA', `http://127.0.0.1:${fixturePort}/feed.xml`, 'c1', 'Test');
      const feed = db.getGuildRssFeeds('guildA')[0];

      const res = await fetch(`${app.baseUrl}/admin/integrations-health/rss/${feed.id}/retry`, { method: 'POST' });
      const data = await res.json();

      expect(data.success).toBe(false);
      expect(data.error).toBe('HTTP 503');
      expect(db.getGuildRssFeeds('guildA')[0].consecutive_failures).toBe(1);
    });

    test('يرفض إعادة محاولة فيد سيرفر آخر (404، بدون أي تسجيل)', async () => {
      db.addRssFeed('guildOther', `http://127.0.0.1:${fixturePort}/feed.xml`, 'c1', 'Test');
      const foreignFeed = db.getGuildRssFeeds('guildOther')[0];

      const res = await fetch(`${app.baseUrl}/admin/integrations-health/rss/${foreignFeed.id}/retry`, { method: 'POST' });
      expect(res.status).toBe(404);
      // ما تحرّك أي شيء بصف السيرفر الثاني
      expect(db.getGuildRssFeeds('guildOther')[0].last_checked_at).toBeNull();
    });

    test('يرفض معرّف غير موجود إطلاقاً', async () => {
      const res = await fetch(`${app.baseUrl}/admin/integrations-health/rss/99999/retry`, { method: 'POST' });
      expect(res.status).toBe(404);
    });

    test('لا يتحرك last_item_guid لعنصر لم يُنشر فعلياً (منع فقدان محتوى)', async () => {
      db.addRssFeed('guildA', `http://127.0.0.1:${fixturePort}/feed.xml`, 'c1', 'Test');
      let feed = db.getGuildRssFeeds('guildA')[0];

      // الفحص الأول يؤسس خط الأساس
      await fetch(`${app.baseUrl}/admin/integrations-health/rss/${feed.id}/retry`, { method: 'POST' });
      feed = db.getGuildRssFeeds('guildA')[0];
      expect(feed.last_item_guid).toBe('a');

      // عنصر جديد يظهر بالفيد
      fixtureBody = '<?xml version="1.0"?><rss><channel><item><guid>b</guid><title>B (new)</title></item><item><guid>a</guid><title>A</title></item></channel></rss>';

      await fetch(`${app.baseUrl}/admin/integrations-health/rss/${feed.id}/retry`, { method: 'POST' });
      feed = db.getGuildRssFeeds('guildA')[0];
      expect(feed.last_item_guid).toBe('a');
    });
  });

  describe('POST /stream/:id/retry', () => {
    test('يرفض إعادة محاولة متابعة بث سيرفر آخر', async () => {
      db.addStreamWatcher('guildOther', 'twitch', 'chan1', 'c1', null, null);
      const foreignWatcher = db.getGuildStreamWatchers('guildOther')[0];

      const res = await fetch(`${app.baseUrl}/admin/integrations-health/stream/${foreignWatcher.id}/retry`, { method: 'POST' });
      expect(res.status).toBe(404);
    });

    test('يرجع خطأ واضح لما بيانات Twitch ناقصة (بدون تعطّل)', async () => {
      db.addStreamWatcher('guildA', 'twitch', 'chan1', 'c1', null, null);
      const watcher = db.getGuildStreamWatchers('guildA')[0];

      const res = await fetch(`${app.baseUrl}/admin/integrations-health/stream/${watcher.id}/retry`, { method: 'POST' });
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(false);
      expect(db.getGuildStreamWatchers('guildA')[0].last_error).toContain('Twitch');
    });
  });

  describe('POST /webhook/:id/test', () => {
    test('يرسل نبضة اختبار حقيقية وينجح', async () => {
      db.addWebhookRelay('guildA', `http://127.0.0.1:${fixturePort}/hook`, ['ticket'], 'Hook');
      const relay = db.getWebhookRelays('guildA')[0];

      const res = await fetch(`${app.baseUrl}/admin/integrations-health/webhook/${relay.id}/test`, { method: 'POST' });
      const data = await res.json();

      expect(data.success).toBe(true);
      expect(db.getWebhookRelays('guildA')[0].last_success_at).not.toBeNull();
    });

    test('يرفض اختبار ويبهوك سيرفر آخر', async () => {
      db.addWebhookRelay('guildOther', `http://127.0.0.1:${fixturePort}/hook`, [], 'Hook');
      const foreignRelay = db.getWebhookRelays('guildOther')[0];

      const res = await fetch(`${app.baseUrl}/admin/integrations-health/webhook/${foreignRelay.id}/test`, { method: 'POST' });
      expect(res.status).toBe(404);
      expect(db.getWebhookRelays('guildOther')[0].last_checked_at).toBeNull();
    });
  });
});
