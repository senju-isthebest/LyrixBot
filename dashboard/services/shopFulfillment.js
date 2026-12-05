'use strict';

async function confirmAndFulfillOrderViaRest(db, discordApi, guildId, orderId, confirmedByLabel) {
  const order = db.getShopOrder(orderId, guildId);
  if (!order) return { ok: false, reason: 'order_not_found' };

  const confirmed = db.confirmShopOrder(orderId, guildId, confirmedByLabel);
  if (!confirmed) return { ok: false, reason: 'not_pending', order };

  const product = order.product_id ? db.getShopProduct(order.product_id, guildId) : null;

  if (product?.reward_type === 'add_role' && product.reward_role_id) {
    try {
      await discordApi.addGuildMemberRole(guildId, order.buyer_user_id, product.reward_role_id);
    } catch (err) {
      console.error('[ShopFulfillment] فشل منح الرتبة عبر REST:', err.message);
    }
  }
  if (product?.stock != null && !db.decrementShopProductStock(product.id, guildId)) {
    db.queueDashboardNotification(guildId, 'shop_oversold', `⚠️ بيع زائد — طلب #${order.id}`, `${order.product_name_snapshot}: نفد المخزون قبل التأكيد. راجع الطلب يدوياً (تسليم أو استرداد).`, 'warning');
  }
  db.queueDashboardNotification(guildId, 'shop_sale', `💰 بيع جديد #${order.id}`, `${order.product_name_snapshot} — ${order.price_snapshot} ${order.currency_label_snapshot}`, 'success');

  if (order.channel_id) {
    try {
      await discordApi.sendChannelMessage(order.channel_id, {
        embeds: [{
          color: 0x57F287,
          title: '✅ تم تأكيد الدفع وإكمال الطلب',
          description: `أكّده: ${confirmedByLabel}${product?.reward_type === 'add_role' ? ' — تم منح الرتبة تلقائياً.' : ' — يحتاج تسليم يدوي (ليست رتبة تلقائية).'}`,
        }],
      });
    } catch (err) {
      console.error('[ShopFulfillment] فشل إرسال رسالة التأكيد بالتذكرة:', err.message);
    }
  }

  return { ok: true, order, product };
}

module.exports = { confirmAndFulfillOrderViaRest };
