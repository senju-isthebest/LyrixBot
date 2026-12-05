'use strict';

const express = require('express');
const router = express.Router();

const db = require('../../utils/database');
const { logError } = require('../services/errorTracking');
const discordApi = require('../services/discordApi');
const paypal = require('../../utils/paypalClient');
const { confirmAndFulfillOrderViaRest } = require('../services/shopFulfillment');

router.post('/webhooks/paypal/:guildId', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
  const { guildId } = req.params;

  const gateway = db.getPaymentGateway(guildId, 'paypal');
  if (!gateway || !gateway.enabled || !gateway.client_id || !gateway.client_secret || !gateway.webhook_id) {
    return res.status(404).json({ error: 'not_configured' });
  }

  let event;
  try {
    event = JSON.parse(req.body.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'invalid_json' });
  }

  const credentials = {
    clientId: gateway.client_id,
    clientSecret: gateway.client_secret,
    webhookId: gateway.webhook_id,
    mode: gateway.mode || 'live',
  };

  let verified = false;
  try {
    verified = await paypal.verifyWebhookSignature(credentials, req.headers, event);
  } catch (err) {
    logError('PayPalWebhookVerify', err, { guildId });
    return res.status(400).json({ error: 'verification_failed' });
  }
  if (!verified) {
    console.warn('[PayPalWebhook] توقيع غير صالح — تم رفض الحدث.', { guildId, eventType: event?.event_type });
    return res.status(400).json({ error: 'invalid_signature' });
  }

  try {
    if (event.event_type === 'CHECKOUT.ORDER.APPROVED') {
      const paypalOrderId = event.resource?.id;
      if (paypalOrderId) {
        await paypal.captureOrder(credentials, paypalOrderId).catch((err) => {
          console.error('[PayPalWebhook] فشل التقاط الدفعة:', err.message);
        });
      }
    } else if (event.event_type === 'PAYMENT.CAPTURE.COMPLETED') {
      const internalOrderId = parseInt(event.resource?.custom_id, 10);
      if (Number.isFinite(internalOrderId)) {
        const result = await confirmAndFulfillOrderViaRest(db, discordApi, guildId, internalOrderId, 'PayPal (تلقائي)');
        if (!result.ok) {
          console.warn('[PayPalWebhook] استلمنا دفعة مكتملة لطلب ما انأكّد:', { guildId, internalOrderId, reason: result.reason });
        }
      }
    }
  } catch (err) {
    logError('PayPalWebhookProcess', err, { guildId, eventType: event?.event_type });
  }

  res.status(200).json({ received: true });
});

module.exports = router;
