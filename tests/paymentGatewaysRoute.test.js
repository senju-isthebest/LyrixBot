const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

jest.mock('../utils/paypalClient');

describe('لوحة التحكم /admin/payment-gateways — مسارات حقيقية', () => {
  let db, tmpPath, app, setFlash, paypal;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    paypal = require('../utils/paypalClient');
    setFlash = jest.fn();
    const route = require('../dashboard/routes/admin/payment-gateways');
    app = await startTestApp(route, { db, setFlash, env: { BASE_URL: 'https://example.com' } }, { guildId: 'guildA' });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('POST /admin/payment-gateways/paypal يحفظ الاعتماديات فعلياً', async () => {
    const res = await fetch(`${app.baseUrl}/admin/payment-gateways/paypal`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: 'cid1', client_secret: 'secret1', webhook_id: 'WH-1', mode: 'sandbox', enabled: 'on' }),
    });
    expect(res.status).toBe(302);
    const gateway = db.getPaymentGateway('guildA', 'paypal');
    expect(gateway.client_id).toBe('cid1');
    expect(gateway.client_secret).toBe('secret1');
    expect(gateway.enabled).toBe(1);
  });

  test('ترك client_secret فاضي بالنموذج يحافظ على السر القديم، لا يمسحه', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'cid1', client_secret: 'original-secret', webhook_id: 'WH-1', mode: 'live', enabled: true });

    await fetch(`${app.baseUrl}/admin/payment-gateways/paypal`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: 'cid1-updated', client_secret: '', webhook_id: 'WH-1', mode: 'live', enabled: 'on' }),
    });

    const gateway = db.getPaymentGateway('guildA', 'paypal');
    expect(gateway.client_id).toBe('cid1-updated'); // تحدّث
    expect(gateway.client_secret).toBe('original-secret'); // ما تغيّر
  });

  test('POST /admin/payment-gateways/paypal/test بدون اعتماديات محفوظة = خطأ واضح، بلا استدعاء PayPal', async () => {
    const res = await fetch(`${app.baseUrl}/admin/payment-gateways/paypal/test`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({}),
    });
    expect(res.status).toBe(302);
    expect(setFlash).toHaveBeenCalledWith(expect.anything(), 'error', expect.stringContaining('احفظهم أولاً'));
    expect(paypal.getAccessToken).not.toHaveBeenCalled();
  });

  test('POST /admin/payment-gateways/paypal/test باعتماديات صحيحة = رسالة نجاح فعلية', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'cid1', client_secret: 'secret1', webhook_id: 'WH-1', mode: 'sandbox', enabled: true });
    paypal.getAccessToken.mockResolvedValue('tok_abc');

    const res = await fetch(`${app.baseUrl}/admin/payment-gateways/paypal/test`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({}),
    });
    expect(res.status).toBe(302);
    expect(setFlash).toHaveBeenCalledWith(expect.anything(), 'success', expect.stringContaining('ناجح'));
    expect(paypal.getAccessToken).toHaveBeenCalledWith({ clientId: 'cid1', clientSecret: 'secret1', mode: 'sandbox' });
  });

  test('POST /admin/payment-gateways/paypal/test باعتماديات خاطئة = رسالة فشل واضحة تحتوي السبب', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'wrong', client_secret: 'wrong', webhook_id: 'WH-1', mode: 'live', enabled: true });
    paypal.getAccessToken.mockRejectedValue(new Error('فشل الحصول على PayPal access token (HTTP 401)'));

    await fetch(`${app.baseUrl}/admin/payment-gateways/paypal/test`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({}),
    });
    expect(setFlash).toHaveBeenCalledWith(expect.anything(), 'error', expect.stringContaining('401'));
  });

  test('كل الإعدادات معزولة حسب السيرفر — سيرفر ثاني ما يشوف اعتماديات هذا السيرفر', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'guildA-cid', client_secret: 'x', webhook_id: 'WH-1', mode: 'live', enabled: true });
    const otherGuildGateway = db.getPaymentGateway('guildOther', 'paypal');
    expect(otherGuildGateway).toBeUndefined();
  });
});
