'use strict';

const { logError } = require('../../services/errorTracking');

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, setFlash } = ctx;
  const paypal = require('../../../utils/paypalClient');

  router.get('/admin/payment-gateways', (req, res) => {
    const gateway = db.getPaymentGateway(req.guildId, 'paypal') || {};
    const baseUrl = (ctx.env?.BASE_URL || '').replace(/\/$/, '');
    res.render('admin/payment-gateways', {
      title: '💳 بوابات الدفع',
      gateway,
      webhookUrl: `${baseUrl}/webhooks/paypal/${req.guildId}`,
    });
  });

  router.post('/admin/payment-gateways/paypal', (req, res) => {
    const { client_id, client_secret, webhook_id, mode } = req.body;
    db.setPaymentGateway(req.guildId, 'paypal', {
      client_id: (client_id || '').trim(),
      client_secret: client_secret && client_secret.trim() ? client_secret.trim() : undefined,
      webhook_id: (webhook_id || '').trim(),
      mode: mode === 'sandbox' ? 'sandbox' : 'live',
      enabled: req.body.enabled === 'on',
    });
    setFlash(req, 'success', 'تم حفظ إعدادات PayPal.');
    res.redirect('/admin/payment-gateways');
  });

  router.post('/admin/payment-gateways/paypal/test', async (req, res) => {
    const gateway = db.getPaymentGateway(req.guildId, 'paypal');
    if (!gateway || !gateway.client_id || !gateway.client_secret) {
      setFlash(req, 'error', 'اكتب Client ID و Secret واحفظهم أولاً قبل الاختبار.');
      return res.redirect('/admin/payment-gateways');
    }
    try {
      await paypal.getAccessToken({ clientId: gateway.client_id, clientSecret: gateway.client_secret, mode: gateway.mode });
      setFlash(req, 'success', '✅ الاتصال ناجح — بيانات الاعتماد صحيحة وPayPal ردّت بنجاح.');
    } catch (err) {
      const errorId = logError('PayPalConnectionTest', err, { guildId: req.guildId });
      setFlash(req, 'error', `❌ فشل الاتصال (رمز: ${errorId}): ${err.message}`);
    }
    res.redirect('/admin/payment-gateways');
  });
};
