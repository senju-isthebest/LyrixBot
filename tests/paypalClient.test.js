jest.mock('undici', () => ({ fetch: jest.fn() }));
const { fetch } = require('undici');
const paypal = require('../utils/paypalClient');

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

describe('utils/paypalClient — عميل PayPal (اختبارات بـ HTTP وهمي، لا اعتماديات حقيقية)', () => {
  beforeEach(() => {
    fetch.mockReset();
  });

  const credentials = { clientId: 'cid', clientSecret: 'secret', mode: 'sandbox', webhookId: 'WH-123' };

  test('getAccessToken يرمي خطأ واضح لو الاعتماديات ناقصة (بدون أي استدعاء شبكة)', async () => {
    await expect(paypal.getAccessToken({ clientId: '', clientSecret: '', mode: 'sandbox' }))
      .rejects.toThrow('بيانات اعتماد PayPal غير مكتملة');
    expect(fetch).not.toHaveBeenCalled();
  });

  test('getAccessToken يرسل Basic auth صحيح ويرجع access_token', async () => {
    fetch.mockResolvedValueOnce(jsonResponse(200, { access_token: 'tok_abc' }));
    const token = await paypal.getAccessToken(credentials);
    expect(token).toBe('tok_abc');

    const [url, opts] = fetch.mock.calls[0];
    expect(url).toContain('sandbox.paypal.com/v1/oauth2/token');
    const expectedAuth = `Basic ${Buffer.from('cid:secret').toString('base64')}`;
    expect(opts.headers.Authorization).toBe(expectedAuth);
    expect(opts.body).toBe('grant_type=client_credentials');
  });

  test('getAccessToken يرمي خطأ واضح لو PayPal رجعت حالة فشل', async () => {
    fetch.mockResolvedValueOnce(jsonResponse(401, { error: 'invalid_client' }));
    await expect(paypal.getAccessToken(credentials)).rejects.toThrow(/فشل الحصول على PayPal access token/);
  });

  test('createOrder يرسل custom_id ومبلغ صحيحين، ويستخرج رابط الموافقة (approve)', async () => {
    fetch
      .mockResolvedValueOnce(jsonResponse(200, { access_token: 'tok_abc' })) // getAccessToken
      .mockResolvedValueOnce(jsonResponse(201, {
        id: 'PAYPAL-ORDER-1',
        links: [
          { rel: 'self', href: 'https://api.paypal.com/v2/checkout/orders/PAYPAL-ORDER-1' },
          { rel: 'approve', href: 'https://www.paypal.com/checkoutnow?token=PAYPAL-ORDER-1' },
        ],
      }));

    const result = await paypal.createOrder(credentials, {
      amount: 9.999, currencyCode: 'USD', internalOrderId: 42, description: 'رتبة VIP',
    });

    expect(result.id).toBe('PAYPAL-ORDER-1');
    expect(result.approveUrl).toBe('https://www.paypal.com/checkoutnow?token=PAYPAL-ORDER-1');

    const [, opts] = fetch.mock.calls[1];
    const sentBody = JSON.parse(opts.body);
    expect(sentBody.purchase_units[0].custom_id).toBe('42');
    expect(sentBody.purchase_units[0].amount.value).toBe('10.00'); // مقرّب لخانتين عشريتين، نص PayPal الرسمي
    expect(sentBody.purchase_units[0].amount.currency_code).toBe('USD');
  });

  test('createOrder يرمي خطأ واضح لو PayPal رفضت الطلب (مثلاً عملة غير مدعومة)', async () => {
    fetch
      .mockResolvedValueOnce(jsonResponse(200, { access_token: 'tok_abc' }))
      .mockResolvedValueOnce(jsonResponse(422, { name: 'UNPROCESSABLE_ENTITY', message: 'Currency not supported' }));

    await expect(paypal.createOrder(credentials, { amount: 5, currencyCode: 'XXX', internalOrderId: 1 }))
      .rejects.toThrow(/فشل إنشاء طلب PayPal/);
  });

  test('captureOrder يستدعي endpoint الالتقاط الصحيح بمعرّف الطلب', async () => {
    fetch
      .mockResolvedValueOnce(jsonResponse(200, { access_token: 'tok_abc' }))
      .mockResolvedValueOnce(jsonResponse(201, { id: 'PAYPAL-ORDER-1', status: 'COMPLETED' }));

    const result = await paypal.captureOrder(credentials, 'PAYPAL-ORDER-1');
    expect(result.status).toBe('COMPLETED');
    const [url] = fetch.mock.calls[1];
    expect(url).toContain('/v2/checkout/orders/PAYPAL-ORDER-1/capture');
  });

  test('verifyWebhookSignature يرمي خطأ لو ترويسة أساسية مفقودة (بدون استدعاء شبكة إطلاقاً)', async () => {
    await expect(paypal.verifyWebhookSignature(credentials, { 'paypal-transmission-id': 'x' }, {}))
      .rejects.toThrow(/ترويسة webhook مفقودة/);
    expect(fetch).not.toHaveBeenCalled();
  });

  test('verifyWebhookSignature يرسل كل الحقول المطلوبة لـ endpoint التحقق الرسمي، ويرجع true فقط لو SUCCESS', async () => {
    const headers = {
      'PAYPAL-TRANSMISSION-ID': 'tid-1',
      'PAYPAL-TRANSMISSION-TIME': '2026-01-01T00:00:00Z',
      'PAYPAL-CERT-URL': 'https://api.paypal.com/cert.pem',
      'PAYPAL-AUTH-ALGO': 'SHA256withRSA',
      'PAYPAL-TRANSMISSION-SIG': 'sig-value',
    };
    const webhookBody = { event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { custom_id: '42' } };

    fetch
      .mockResolvedValueOnce(jsonResponse(200, { access_token: 'tok_abc' }))
      .mockResolvedValueOnce(jsonResponse(200, { verification_status: 'SUCCESS' }));

    const verified = await paypal.verifyWebhookSignature(credentials, headers, webhookBody);
    expect(verified).toBe(true);

    const [url, opts] = fetch.mock.calls[1];
    expect(url).toContain('/v1/notifications/verify-webhook-signature');
    const sentBody = JSON.parse(opts.body);
    expect(sentBody.transmission_id).toBe('tid-1');
    expect(sentBody.webhook_id).toBe('WH-123');
    expect(sentBody.webhook_event).toEqual(webhookBody);
  });

  test('verifyWebhookSignature يرجع false صراحة لو PayPal قالت FAILURE — لا نفترض النجاح أبداً', async () => {
    const headers = {
      'paypal-transmission-id': 'tid-1', 'paypal-transmission-time': 't', 'paypal-cert-url': 'u',
      'paypal-auth-algo': 'a', 'paypal-transmission-sig': 's',
    };
    fetch
      .mockResolvedValueOnce(jsonResponse(200, { access_token: 'tok_abc' }))
      .mockResolvedValueOnce(jsonResponse(200, { verification_status: 'FAILURE' }));

    const verified = await paypal.verifyWebhookSignature(credentials, headers, {});
    expect(verified).toBe(false);
  });
});
