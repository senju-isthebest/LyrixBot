'use strict';

async function refundOrderViaRest(db, discordApi, guildId, orderId, refundedBy, reason) {
  const order = db.getShopOrder(orderId, guildId);
  if (!order) return { ok: false, reason: 'order_not_found' };
  if (!db.refundShopOrder(orderId, guildId, refundedBy, reason)) return { ok: false, reason: 'not_confirmed', order };

  const product = order.product_id ? db.getShopProduct(order.product_id, guildId) : null;
  const stockRestored = product ? db.restoreShopProductStock(product.id, guildId) : false;

  let roleRemoved = null;
  if (product?.reward_type === 'add_role' && product.reward_role_id) {
    try { await discordApi.removeGuildMemberRole(guildId, order.buyer_user_id, product.reward_role_id); roleRemoved = true; }
    catch (err) { roleRemoved = false; console.error('[ShopRefund] فشل سحب الرتبة عبر REST:', err.message); }
  }
  db.queueDashboardNotification(guildId, 'shop_refund', `↩️ استرداد طلب #${order.id}`,
    `${order.product_name_snapshot} — ${order.price_snapshot} ${order.currency_label_snapshot}${roleRemoved === false ? ' — ⚠️ تعذّر سحب الرتبة، اسحبها يدوياً.' : ''}`, 'warning');
  return { ok: true, order, product, roleRemoved, stockRestored };
}

module.exports = { refundOrderViaRest };
