const express = require('express');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

jest.mock('../utils/paypalClient');
jest.mock('../dashboard/services/discordApi');

function startWebhookTestApp() {
  const app = express();
  const webhookRoutes = require('../dashboard/routes/webhooks');
  app.use('/', webhookRoutes);
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const { port } = server.address();
      resolve({ baseUrl: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

describe('POST /webhooks/paypal/:guildId — مسار حقيقي، PayPal ومنطق Discord محاكيان', () => {
  let db, tmpPath, app, paypal, discordApi;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    paypal = require('../utils/paypalClient');
    discordApi = require('../dashboard/services/discordApi');
    app = await startWebhookTestApp();
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  function rawBody(obj) {
    return Buffer.from(JSON.stringify(obj));
  }

  test('سيرفر بلا PayPal مُعَدّ = 404 فوراً، بلا أي محاولة تحقق توقيع', async () => {
    const res = await fetch(`${app.baseUrl}/webhooks/paypal/guildA`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: rawBody({ event_type: 'PAYMENT.CAPTURE.COMPLETED' }),
    });
    expect(res.status).toBe(404);
    expect(paypal.verifyWebhookSignature).not.toHaveBeenCalled();
  });

  test('توقيع غير صالح = 400، ولا يتغيّر أي شيء بقاعدة البيانات', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'cid', client_secret: 'secret', webhook_id: 'WH-1', mode: 'sandbox', enabled: true });
    const productId = db.createShopProduct('guildA', { name: 'x', price: 5, reward_type: 'add_role', reward_role_id: 'r1' });
    const product = db.getShopProduct(productId, 'guildA');
    const orderId = db.createShopOrder('guildA', { product, buyerUserId: 'buyer1' });

    paypal.verifyWebhookSignature.mockResolvedValue(false);

    const res = await fetch(`${app.baseUrl}/webhooks/paypal/guildA`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: rawBody({ event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { custom_id: String(orderId) } }),
    });

    expect(res.status).toBe(400);
    expect(db.getShopOrder(orderId, 'guildA').status).toBe('pending'); // ما تأكّد
    expect(discordApi.addGuildMemberRole).not.toHaveBeenCalled();
  });

  test('خطأ أثناء استدعاء التحقق نفسه (مثلاً PayPal غير متاحة) = 400، fail closed', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'cid', client_secret: 'secret', webhook_id: 'WH-1', mode: 'sandbox', enabled: true });
    paypal.verifyWebhookSignature.mockRejectedValue(new Error('network down'));

    const res = await fetch(`${app.baseUrl}/webhooks/paypal/guildA`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: rawBody({ event_type: 'PAYMENT.CAPTURE.COMPLETED' }),
    });
    expect(res.status).toBe(400);
  });

  test('CHECKOUT.ORDER.APPROVED صالح: يستدعي captureOrder بمعرّف طلب PayPal الصحيح', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'cid', client_secret: 'secret', webhook_id: 'WH-1', mode: 'sandbox', enabled: true });
    paypal.verifyWebhookSignature.mockResolvedValue(true);
    paypal.captureOrder.mockResolvedValue({ status: 'COMPLETED' });

    const res = await fetch(`${app.baseUrl}/webhooks/paypal/guildA`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: rawBody({ event_type: 'CHECKOUT.ORDER.APPROVED', resource: { id: 'PAYPAL-ORDER-XYZ' } }),
    });

    expect(res.status).toBe(200);
    expect(paypal.captureOrder).toHaveBeenCalledWith(expect.objectContaining({ clientId: 'cid' }), 'PAYPAL-ORDER-XYZ');
  });

  test('PAYMENT.CAPTURE.COMPLETED صالح مع custom_id مطابق: يؤكّد الطلب فعلياً ويمنح الرتبة عبر REST', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'cid', client_secret: 'secret', webhook_id: 'WH-1', mode: 'sandbox', enabled: true });
    const productId = db.createShopProduct('guildA', { name: 'رتبة', price: 5, reward_type: 'add_role', reward_role_id: 'role1' });
    const product = db.getShopProduct(productId, 'guildA');
    const orderId = db.createShopOrder('guildA', { product, buyerUserId: 'buyer1', channelId: 'chan1' });

    paypal.verifyWebhookSignature.mockResolvedValue(true);
    discordApi.addGuildMemberRole.mockResolvedValue({});
    discordApi.sendChannelMessage.mockResolvedValue({});

    const res = await fetch(`${app.baseUrl}/webhooks/paypal/guildA`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: rawBody({ event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { custom_id: String(orderId) } }),
    });

    expect(res.status).toBe(200);
    expect(db.getShopOrder(orderId, 'guildA').status).toBe('confirmed');
    expect(db.getShopOrder(orderId, 'guildA').confirmed_by_user_id).toBe('PayPal (تلقائي)');
    expect(discordApi.addGuildMemberRole).toHaveBeenCalledWith('guildA', 'buyer1', 'role1');
  });

  test('نفس حدث PAYMENT.CAPTURE.COMPLETED مُعاد إرساله (PayPal ترسل أكثر من مرة أحياناً) — ما يمنح الرتبة مرتين', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'cid', client_secret: 'secret', webhook_id: 'WH-1', mode: 'sandbox', enabled: true });
    const productId = db.createShopProduct('guildA', { name: 'رتبة', price: 5, reward_type: 'add_role', reward_role_id: 'role1' });
    const product = db.getShopProduct(productId, 'guildA');
    const orderId = db.createShopOrder('guildA', { product, buyerUserId: 'buyer1' });

    paypal.verifyWebhookSignature.mockResolvedValue(true);
    discordApi.addGuildMemberRole.mockResolvedValue({});
    discordApi.sendChannelMessage.mockResolvedValue({});

    const payload = rawBody({ event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { custom_id: String(orderId) } });

    const res1 = await fetch(`${app.baseUrl}/webhooks/paypal/guildA`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload });
    const res2 = await fetch(`${app.baseUrl}/webhooks/paypal/guildA`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload });

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(discordApi.addGuildMemberRole).toHaveBeenCalledTimes(1);
  });

  test('custom_id يشير لطلب سيرفر آخر تماماً — ما يتأكّد ولا يُمنح شيء (عزل حسب guildId بالمسار)', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'cid', client_secret: 'secret', webhook_id: 'WH-1', mode: 'sandbox', enabled: true });
    const productId = db.createShopProduct('guildOther', { name: 'رتبة', price: 5, reward_type: 'add_role', reward_role_id: 'role1' });
    const product = db.getShopProduct(productId, 'guildOther');
    const otherGuildOrderId = db.createShopOrder('guildOther', { product, buyerUserId: 'buyer1' });

    paypal.verifyWebhookSignature.mockResolvedValue(true);

    const res = await fetch(`${app.baseUrl}/webhooks/paypal/guildA`, { // الرابط لسيرفر A، لكن الطلب يخص سيرفر آخر
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: rawBody({ event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { custom_id: String(otherGuildOrderId) } }),
    });

    expect(res.status).toBe(200);
    expect(db.getShopOrder(otherGuildOrderId, 'guildOther').status).toBe('pending'); // لسا معلّق
    expect(discordApi.addGuildMemberRole).not.toHaveBeenCalled();
  });

  test('جسم JSON مشوّه = 400 واضح، بلا استثناء غير مُعالَج', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'cid', client_secret: 'secret', webhook_id: 'WH-1', mode: 'sandbox', enabled: true });
    const res = await fetch(`${app.baseUrl}/webhooks/paypal/guildA`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not valid json',
    });
    expect(res.status).toBe(400);
  });
});
