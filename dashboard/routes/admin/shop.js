'use strict';

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, setFlash, discordApi } = ctx;
  const { toCsv } = require('../../../utils/csv');
  const SNOWFLAKE = /^\d{17,20}$/;
  const ORDER_STATUSES = ['pending', 'confirmed', 'cancelled', 'refunded'];
  const { refundOrderViaRest } = require('../../services/shopRefund');
  const MAX_PRICE = 1000000;
  const MAX_STOCK = 1000000;

  router.get('/admin/shop', (req, res) => {
    const products = db.getShopProducts(req.guildId);
    const status = ORDER_STATUSES.includes(req.query.status) ? req.query.status : null;
    const orders = db.getShopOrders(req.guildId, { limit: 30, status });
    const stats = db.getShopStats(req.guildId);
    const coupons = db.getShopCoupons(req.guildId);
    res.render('admin/shop', { title: '🛒 متجر السيرفر', products, orders, stats, coupons, orderStatus: status || '' });
  });

  function parseProductBody(body) {
    const price = parseFloat(body.price);
    return {
      name: (body.name || '').trim(),
      description: (body.description || '').trim(),
      price: Number.isFinite(price) && price >= 0 ? price : null,
      currency_label: (body.currency_label || 'USD').trim().slice(0, 20),
      payment_instructions: (body.payment_instructions || '').trim(),
      reward_type: body.reward_type === 'add_role' ? 'add_role' : 'manual',
      reward_role_id: body.reward_type === 'add_role' ? (body.reward_role_id || '').trim() || null : null,
      stock: body.stock === '' || body.stock == null ? null : parseInt(body.stock, 10),
      enabled: body.enabled === 'on',
      probot_enabled: body.probot_enabled === 'on',
    };
  }

  async function validateProduct(guildId, data, body) {
    if (!data.name || data.price === null) return 'admin.shop.flash.nameOrPrice';
    if (data.name.length > 100 || data.description.length > 500 || data.payment_instructions.length > 1000) return 'admin.shop.flash.tooLong';
    if (data.price > MAX_PRICE) return 'admin.shop.flash.priceRange';
    const rawStock = body.stock;
    if (rawStock !== '' && rawStock != null) {
      if (!/^\d+$/.test(String(rawStock).trim()) || Number(rawStock) > MAX_STOCK) return 'admin.shop.flash.stockInvalid';
    }
    if (data.reward_type === 'add_role') {
      if (!data.reward_role_id || !SNOWFLAKE.test(data.reward_role_id)) return 'admin.shop.flash.roleInvalid';
      let roles;
      try { roles = await discordApi.getGuildRoles(guildId); } catch { return 'admin.shop.flash.roleUnverified'; }
      if (!Array.isArray(roles) || !roles.some(r => String(r.id) === data.reward_role_id && r.id !== guildId && !r.managed)) return 'admin.shop.flash.roleInvalid';
    }
    return null;
  }

  router.get('/admin/shop/orders.csv', (req, res) => {
    const status = ORDER_STATUSES.includes(req.query.status) ? req.query.status : null;
    const orders = db.getShopOrders(req.guildId, { status, limit: 5000 });
    const csv = toCsv(
      ['order_id', 'product', 'price', 'currency', 'buyer_user_id', 'status', 'confirmed_by', 'confirmed_at', 'created_at'],
      orders.map(o => [o.id, o.product_name_snapshot, o.price_snapshot, o.currency_label_snapshot, o.buyer_user_id, o.status, o.confirmed_by_user_id || '', o.confirmed_at || '', o.created_at]),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="shop-orders-${req.guildId}-${Date.now()}.csv"`);
    res.send(`\uFEFF${csv}\n`);
  });

  router.post('/admin/shop/create', async (req, res) => {
    const data = parseProductBody(req.body);
    const err = await validateProduct(req.guildId, data, req.body);
    if (err) { setFlash(req, 'error', res.locals.t(err)); return res.redirect('/admin/shop'); }
    db.createShopProduct(req.guildId, data);
    setFlash(req, 'success', 'تم إضافة المنتج.');
    res.redirect('/admin/shop');
  });

  router.post('/admin/shop/:id/update', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const data = parseProductBody(req.body);
    const err = await validateProduct(req.guildId, data, req.body);
    if (err) { setFlash(req, 'error', res.locals.t(err)); return res.redirect('/admin/shop'); }
    const ok = db.updateShopProduct(id, req.guildId, data);
    setFlash(req, ok ? 'success' : 'error', ok ? 'تم حفظ المنتج.' : 'ما لقيت هذا المنتج.');
    res.redirect('/admin/shop');
  });

  router.post('/admin/shop/:id/delete', (req, res) => {
    const id = parseInt(req.params.id, 10);
    const ok = db.deleteShopProduct(id, req.guildId);
    setFlash(req, ok ? 'success' : 'error', ok ? 'تم حذف المنتج.' : 'ما لقيت هذا المنتج.');
    res.redirect('/admin/shop');
  });

  router.post('/admin/shop/orders/:id/refund', async (req, res) => {
    const t = res.locals.t;
    const id = parseInt(req.params.id, 10);
    const reason = String(req.body.reason || '').trim();
    if (!Number.isInteger(id) || !reason || reason.length > 200) { setFlash(req, 'error', t('admin.shop.flash.refundReason')); return res.redirect('/admin/shop'); }
    const who = req.session?.user?.id ? `dashboard:${req.session.user.id}` : 'dashboard';
    const r = await refundOrderViaRest(db, discordApi, req.guildId, id, who, reason);
    if (!r.ok) setFlash(req, 'error', t(r.reason === 'order_not_found' ? 'admin.shop.flash.orderNotFound' : 'admin.shop.flash.notRefundable'));
    else setFlash(req, r.roleRemoved === false ? 'warning' : 'success', t(r.roleRemoved === false ? 'admin.shop.flash.refundedRoleFailed' : 'admin.shop.flash.refunded'));
    res.redirect('/admin/shop');
  });

  const MAX_COUPONS = 200;
  router.post('/admin/shop/coupons/create', (req, res) => {
    const t = res.locals.t;
    const fail = (k) => { setFlash(req, 'error', t(k)); return res.redirect('/admin/shop'); };
    const code = String(req.body.code || '').trim().toUpperCase();
    if (!db.SHOP_COUPON_CODE_RE.test(code)) return fail('admin.shop.flash.couponCode');
    const pct = Number(req.body.percent_off);
    if (!Number.isInteger(pct) || pct < 1 || pct > db.SHOP_COUPON_MAX_PERCENT) return fail('admin.shop.flash.couponPercent');
    let maxUses = null;
    if (req.body.max_uses !== undefined && req.body.max_uses !== '') {
      maxUses = Number(req.body.max_uses);
      if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1000000) return fail('admin.shop.flash.couponUses');
    }
    let expiresAt = null;
    if (req.body.expires_at) {
      const d = new Date(String(req.body.expires_at));
      if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) return fail('admin.shop.flash.couponExpiry');
      expiresAt = d.toISOString();
    }
    let productId = null;
    if (req.body.product_id) {
      productId = parseInt(req.body.product_id, 10);
      if (!db.getShopProduct(productId, req.guildId)) return fail('admin.shop.flash.couponProduct'); // منتج سيرفر آخر مرفوض
    }
    if (db.getShopCoupons(req.guildId).length >= MAX_COUPONS) return fail('admin.shop.flash.couponLimit');
    const id = db.createShopCoupon(req.guildId, { code, percentOff: pct, maxUses, expiresAt, productId }, req.session?.user?.id || null);
    if (!id) return fail('admin.shop.flash.couponExists');
    setFlash(req, 'success', t('admin.shop.flash.couponCreated'));
    res.redirect('/admin/shop');
  });

  router.post('/admin/shop/coupons/:id/toggle', (req, res) => {
    const id = parseInt(req.params.id, 10);
    const c = db.getShopCoupons(req.guildId).find(x => x.id === id);
    if (c) db.setShopCouponActive(id, req.guildId, !c.active);
    res.redirect('/admin/shop');
  });
};
