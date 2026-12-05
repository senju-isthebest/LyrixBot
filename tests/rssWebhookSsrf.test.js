const http = require('http');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('SSRF: فيدات RSS وويبهوكات الأحداث ترفض عناوين IP الداخلية/المحجوزة', () => {
  let db, tmpPath;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    jest.resetModules();
  });

  afterEach(() => {
    cleanupTestDb(tmpPath);
  });

  test('فحص فيد RSS يرفض رابطاً يشاور نقطة metadata السحابية (169.254.169.254)', async () => {
    const { checkSingleRssFeed } = require('../utils/rssRelay');
    db.addRssFeed('g1', 'http://169.254.169.254/latest/meta-data/', 'c1', 'evil');
    const feed = db.getGuildRssFeeds('g1')[0];

    const result = await checkSingleRssFeed(null, feed);
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/رابط مرفوض/);
    expect(db.getGuildRssFeeds('g1')[0].last_error).toMatch(/رابط مرفوض/);
  });

  test('فحص فيد RSS يرفض عنوان loopback (127.0.0.1) خارج بيئة الاختبار الصريحة', async () => {
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    jest.resetModules();
    const prodDb = require('../utils/database');
    const { checkSingleRssFeed: checkProd } = require('../utils/rssRelay');

    const server = http.createServer((req, res) => { res.writeHead(200); res.end('<rss></rss>'); });
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;

    try {
      prodDb.addRssFeed('g1', `http://127.0.0.1:${port}/feed.xml`, 'c1', 'test');
      const feed = prodDb.getGuildRssFeeds('g1')[0];
      const result = await checkProd(null, feed);
      expect(result.success).toBe(false);
      expect(result.error).toMatch(/رابط مرفوض/);
    } finally {
      process.env.NODE_ENV = originalEnv;
      await new Promise((resolve) => server.close(resolve));
      jest.resetModules();
    }
  });

  test('نبضة اختبار الويبهوك ترفض رابطاً يشاور نقطة metadata السحابية', async () => {
    const { sendTestWebhook } = require('../utils/webhookRelay');
    db.addWebhookRelay('g1', 'http://169.254.169.254/latest/meta-data/', [], 'evil-hook');
    const relay = db.getWebhookRelays('g1')[0];

    const result = await sendTestWebhook(relay);
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/رابط مرفوض/);
  });

  test('نبضة اختبار الويبهوك ترفض عنوان loopback خارج بيئة الاختبار الصريحة', async () => {
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    jest.resetModules();
    const prodDb = require('../utils/database');
    const { sendTestWebhook: sendProd } = require('../utils/webhookRelay');

    const server = http.createServer((req, res) => { res.writeHead(200); res.end('ok'); });
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;

    try {
      prodDb.addWebhookRelay('g1', `http://127.0.0.1:${port}/hook`, [], 'test');
      const relay = prodDb.getWebhookRelays('g1')[0];
      const result = await sendProd(relay);
      expect(result.success).toBe(false);
      expect(result.error).toMatch(/رابط مرفوض/);
    } finally {
      process.env.NODE_ENV = originalEnv;
      await new Promise((resolve) => server.close(resolve));
      jest.resetModules();
    }
  });

  test('روابط عامة شرعية لسا تعمل عادي (الإصلاح ما يعطّل الاستخدام الطبيعي)', async () => {
    const { checkSingleRssFeed } = require('../utils/rssRelay');
    const server = http.createServer((req, res) => {
      res.writeHead(200);
      res.end('<?xml version="1.0"?><rss><channel><item><guid>a</guid><title>A</title></item></channel></rss>');
    });
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;

    try {
      db.addRssFeed('g1', `http://127.0.0.1:${port}/feed.xml`, 'c1', 'legit');
      const feed = db.getGuildRssFeeds('g1')[0];
      const result = await checkSingleRssFeed(null, feed);
      expect(result.success).toBe(true);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
