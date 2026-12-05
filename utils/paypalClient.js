'use strict';

const { fetch } = require('undici');

const BASE_URLS = {
  live: 'https://api-m.paypal.com',
  sandbox: 'https://api-m.sandbox.paypal.com',
};

function baseUrl(mode) {
  return BASE_URLS[mode] || BASE_URLS.live;
}

async function getAccessToken({ clientId, clientSecret, mode }) {
  if (!clientId || !clientSecret) {
    throw new Error('بيانات اعتماد PayPal غير مكتملة (Client ID/Secret).');
  }
  const res = await fetch(`${baseUrl(mode)}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`فشل الحصول على PayPal access token (HTTP ${res.status}): ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  return data.access_token;
}

async function createOrder(credentials, { amount, currencyCode, internalOrderId, description }) {
  const token = await getAccessToken(credentials);
  const res = await fetch(`${baseUrl(credentials.mode)}/v2/checkout/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [{
        custom_id: String(internalOrderId),
        description: (description || '').slice(0, 127),
        amount: { currency_code: currencyCode, value: Number(amount).toFixed(2) },
      }],
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`فشل إنشاء طلب PayPal (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  const data = await res.json();
  const approveLink = (data.links || []).find((l) => l.rel === 'approve');
  return { id: data.id, approveUrl: approveLink?.href || null };
}

async function captureOrder(credentials, paypalOrderId) {
  const token = await getAccessToken(credentials);
  const res = await fetch(`${baseUrl(credentials.mode)}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`فشل التقاط دفعة PayPal (HTTP ${res.status}): ${JSON.stringify(data).slice(0, 300)}`);
  }
  return data;
}

async function verifyWebhookSignature(credentials, headers, body) {
  const h = {};
  for (const [key, value] of Object.entries(headers)) h[key.toLowerCase()] = value;

  const required = ['paypal-transmission-id', 'paypal-transmission-time', 'paypal-cert-url', 'paypal-auth-algo', 'paypal-transmission-sig'];
  for (const key of required) {
    if (!h[key]) throw new Error(`ترويسة webhook مفقودة: ${key}`);
  }

  const token = await getAccessToken(credentials);
  const res = await fetch(`${baseUrl(credentials.mode)}/v1/notifications/verify-webhook-signature`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      auth_algo: h['paypal-auth-algo'],
      cert_url: h['paypal-cert-url'],
      transmission_id: h['paypal-transmission-id'],
      transmission_sig: h['paypal-transmission-sig'],
      transmission_time: h['paypal-transmission-time'],
      webhook_id: credentials.webhookId,
      webhook_event: body,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`فشل استدعاء التحقق من توقيع PayPal (HTTP ${res.status}): ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  return data.verification_status === 'SUCCESS';
}

module.exports = { getAccessToken, createOrder, captureOrder, verifyWebhookSignature };
