'use strict';

const {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { botT } = require('./botI18n');
const {
  getShopProducts, getShopProduct, createShopOrderIfAvailable, getShopProductAvailability, getShopOrder, confirmShopOrder,
  cancelShopOrder, decrementShopProductStock, queueDashboardNotification,
  getPaymentGateway, setShopOrderPaypalId, checkShopCoupon, discountedShopPrice,
} = require('./database');
const { COLOR_PRIMARY, COLOR_SUCCESS, COLOR_ERROR, COLOR_GOLD } = require('./config');
const { getConfig } = require('./configResolver');
const { applyGuildBranding } = require('./guildBranding');
const { openTicket, isTicketStaff } = require('./ticketHandler');
const paypal = require('./paypalClient');
const { getProbotBankId, requiredNetForPrice } = require('./probotPayments');
const { logError } = require('./errorTracking');

const PAYPAL_SUPPORTED_CURRENCIES = new Set(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'CHF', 'SEK', 'NOK', 'DKK', 'NZD', 'SGD', 'HKD', 'MXN', 'BRL']);

function buildShopBrowseEmbed(guildId, products) {
  const embed = new EmbedBuilder()
    .setColor(COLOR_GOLD)
    .setTitle(botT(guildId, 'shop.title'))
    .setDescription(products.length
      ? botT(guildId, 'shop.pickProduct')
      : botT(guildId, 'shop.noProducts'));
  if (products.length) {
    embed.addFields(products.map((p) => ({
      name: `${p.name} — ${p.price} ${p.currency_label}`,
      value: (p.description || botT(guildId, 'shop.noDescription')) + (p.stock != null ? `\n${botT(guildId, 'shop.stockLeft', { n: p.stock })}` : ''),
    })));
  }
  applyGuildBranding(embed, guildId, { fallbackColor: COLOR_GOLD });
  return embed;
}

function buildShopSelectRow(products, ctx = 'ar') {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('shop_select_product')
    .setPlaceholder(botT(ctx, 'shop.selectPlaceholder'))
    .addOptions(products.slice(0, 25).map((p) => ({
      label: p.name.slice(0, 100),
      description: `${p.price} ${p.currency_label}`.slice(0, 100),
      value: String(p.id),
    })));
  return new ActionRowBuilder().addComponents(menu);
}

async function showShop(interaction) {
  const products = getShopProducts(interaction.guildId, { onlyEnabled: true }).filter((p) => { const a = getShopProductAvailability(p.id, interaction.guildId); return a === null || a > 0; });
  const embed = buildShopBrowseEmbed(interaction.guildId, products);
  const components = products.length ? [buildShopSelectRow(products, interaction)] : [];
  return interaction.reply({ embeds: [embed], components, ephemeral: true });
}

async function handleProductSelect(interaction) {
  const productId = parseInt(interaction.values[0], 10);
  const product = getShopProduct(productId, interaction.guildId);
  if (!product || !product.enabled) {
    return interaction.reply({ content: botT(interaction, 'shop.productGone'), ephemeral: true });
  }
  const avail = getShopProductAvailability(product.id, interaction.guildId); // مخزون − طلبات معلّقة (حجز ناعم)
  if (avail !== null && avail <= 0) {
    return interaction.reply({ content: botT(interaction, 'shop.outOfStock'), ephemeral: true });
  }

  const embed = new EmbedBuilder()
    .setColor(COLOR_PRIMARY)
    .setTitle(botT(interaction, 'shop.confirmTitle', { name: product.name }))
    .setDescription(botT(interaction, 'shop.confirmBody', { price: product.price, currency: product.currency_label }));
  applyGuildBranding(embed, interaction.guildId, { fallbackColor: COLOR_PRIMARY });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`shop_confirm_${product.id}`).setLabel(botT(interaction, 'shop.btnConfirm')).setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`shop_coupon_${product.id}`).setLabel(botT(interaction, 'shop.btnCoupon')).setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('shop_cancel').setLabel(botT(interaction, 'shop.btnCancel')).setStyle(ButtonStyle.Secondary),
  );

  return interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
}

const COUPON_ERROR_CODES = new Set(['invalid', 'wrong_product', 'expired', 'exhausted', 'already_used']);
const couponError = (ctx, code) => botT(ctx, `shop.coupon.${COUPON_ERROR_CODES.has(code) ? code : 'invalid'}`);

async function openCouponModal(interaction, productId) {
  const modal = new ModalBuilder().setCustomId(`shop_couponmodal_${productId}`).setTitle(botT(interaction, 'shop.couponModalTitle'))
    .addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('code').setLabel(botT(interaction, 'shop.couponCodeLabel')).setStyle(TextInputStyle.Short).setMinLength(3).setMaxLength(20).setRequired(true),
    ));
  return interaction.showModal(modal);
}

async function handleCouponSubmit(interaction, productId) {
  const product = getShopProduct(productId, interaction.guildId);
  if (!product || !product.enabled) return interaction.reply({ content: botT(interaction, 'shop.productGone'), ephemeral: true });
  const code = interaction.fields.getTextInputValue('code').trim().toUpperCase();
  const chk = checkShopCoupon(interaction.guildId, code, product.id, interaction.user.id);
  if (chk.error) return interaction.reply({ content: couponError(interaction, chk.error), ephemeral: true });
  const newPrice = discountedShopPrice(product.price, chk.coupon.percent_off);
  const embed = new EmbedBuilder().setColor(COLOR_PRIMARY).setTitle(`🎟️ ${product.name}`)
    .setDescription(botT(interaction, 'shop.discountPreview', { percent: chk.coupon.percent_off, price: product.price, newPrice, currency: product.currency_label }));
  applyGuildBranding(embed, interaction.guildId, { fallbackColor: COLOR_PRIMARY });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`shop_confirm_${product.id}_${chk.coupon.code}`).setLabel(botT(interaction, 'shop.btnConfirmDiscount')).setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('shop_cancel').setLabel(botT(interaction, 'shop.btnCancel')).setStyle(ButtonStyle.Secondary),
  );
  return interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
}

async function handlePurchaseConfirm(interaction, productId, couponCode = null) {
  const product = getShopProduct(productId, interaction.guildId);
  if (!product || !product.enabled) {
    return interaction.reply({ content: botT(interaction, 'shop.productGone'), ephemeral: true });
  }
  const availNow = getShopProductAvailability(product.id, interaction.guildId);
  if (availNow !== null && availNow <= 0) {
    return interaction.reply({ content: botT(interaction, 'shop.soldOutBetween'), ephemeral: true });
  }

  let effPrice = product.price;
  if (couponCode) {
    const pre = checkShopCoupon(interaction.guildId, couponCode, product.id, interaction.user.id);
    if (pre.error) return interaction.reply({ content: couponError(interaction, pre.error), ephemeral: true });
    effPrice = discountedShopPrice(product.price, pre.coupon.percent_off);
  }
  const probotBankId = product.probot_enabled ? getProbotBankId(interaction.guildId) : null;
  const probotRequired = probotBankId ? (requiredNetForPrice(effPrice) || null) : null;

  const departmentId = getConfig(interaction.guildId, 'SHOP_TICKET_DEPARTMENT_ID') || null;
  const embedExtra = [
    { name: botT(interaction, 'shop.fProduct'), value: product.name },
    { name: botT(interaction, 'shop.fPrice'), value: `${effPrice} ${product.currency_label}${couponCode ? ` (${botT(interaction, 'shop.couponWord', { code: couponCode })})` : ''}` },
    { name: botT(interaction, 'shop.fPaymentInstructions'), value: product.payment_instructions || botT(interaction, 'shop.paymentFallback') },
  ];
  if (probotRequired) {
    embedExtra.push({
      name: botT(interaction, 'shop.fProbotAuto'),
      value: `${botT(interaction, 'shop.probotInstruction')}\n\`\`\`#credit ${probotBankId} ${Math.ceil(effPrice)}\`\`\``,
    });
  }
  const result = await openTicket(interaction, departmentId, {
    topicSuffix: botT(interaction, 'shop.topicSuffix', { name: product.name }),
    embedExtra,
  });
  if (!result) return;

  const orderId = createShopOrderIfAvailable(interaction.guildId, {
    product, buyerUserId: interaction.user.id, ticketId: result.ticketId, channelId: result.channel.id, probotRequired,
    couponCode: couponCode || undefined,
    probotFromPrice: couponCode && probotBankId ? (p) => requiredNetForPrice(p) || null : undefined,
  });
  if (orderId && typeof orderId === 'object') {
    await result.channel.send({ content: `${couponError(interaction, orderId.error)} ${botT(interaction, 'shop.noOrderCreated')}` }).catch(() => {});
    return;
  }
  if (orderId === null) {
    await result.channel.send({ content: botT(interaction, 'shop.soldOutBeforeOrder') }).catch(() => {});
    return;
  }

  const orderEmbed = new EmbedBuilder()
    .setColor(COLOR_GOLD)
    .setTitle(botT(interaction, 'shop.orderTitle', { id: orderId }))
    .setDescription(botT(interaction, 'shop.orderStaffHint'))
    .addFields(
      { name: botT(interaction, 'shop.fBuyer'), value: `${interaction.user}`, inline: true },
      { name: botT(interaction, 'shop.fProductPlain'), value: product.name, inline: true },
      { name: botT(interaction, 'shop.fPricePlain'), value: `${effPrice} ${product.currency_label}${couponCode ? ` (${botT(interaction, 'shop.couponWord', { code: couponCode })})` : ''}`, inline: true },
    );
  applyGuildBranding(orderEmbed, interaction.guildId, { fallbackColor: COLOR_GOLD });

  const controlRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`shop_staffconfirm_${orderId}`).setLabel(botT(interaction, 'shop.btnStaffConfirm')).setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`shop_staffcancel_${orderId}`).setLabel(botT(interaction, 'shop.btnStaffCancel')).setStyle(ButtonStyle.Danger),
  );

  const rows = [controlRow];
  if (PAYPAL_SUPPORTED_CURRENCIES.has(product.currency_label.toUpperCase())) {
    const gateway = getPaymentGateway(interaction.guildId, 'paypal');
    if (gateway?.enabled && gateway.client_id && gateway.client_secret) {
      try {
        const paypalOrder = await paypal.createOrder(
          { clientId: gateway.client_id, clientSecret: gateway.client_secret, mode: gateway.mode },
          { amount: effPrice, currencyCode: product.currency_label.toUpperCase(), internalOrderId: orderId, description: product.name },
        );
        if (paypalOrder.approveUrl) {
          setShopOrderPaypalId(orderId, interaction.guildId, paypalOrder.id);
          rows.unshift(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setLabel(botT(interaction, 'shop.btnPaypal')).setStyle(ButtonStyle.Link).setURL(paypalOrder.approveUrl),
          ));
        }
      } catch (err) {
        console.error('[Shop] فشل إنشاء طلب PayPal (سيتم الاعتماد على التأكيد اليدوي فقط):', err.message);
      }
    }
  }

  await result.channel.send({ embeds: [orderEmbed], components: rows });
}

async function fulfillOrder(client, guildId, order, product) {
  if (product?.reward_type === 'add_role' && product.reward_role_id) {
    const guild = client.guilds.cache.get(guildId);
    const member = guild ? await guild.members.fetch(order.buyer_user_id).catch(() => null) : null;
    const role = guild?.roles.cache.get(product.reward_role_id);
    if (member && role) {
      await member.roles.add(role, `Shop order #${order.id}`).catch((err) => console.error('[Shop] فشل منح الرتبة:', err.message));
    }
  }
  if (product?.stock != null && !decrementShopProductStock(product.id, guildId)) {
    queueDashboardNotification(guildId, 'shop_oversold', botT(guildId, 'shop.oversoldTitle', { id: order.id }), botT(guildId, 'shop.oversoldBody', { name: order.product_name_snapshot }), 'warning');
  }
  queueDashboardNotification(guildId, 'shop_sale', botT(guildId, 'shop.saleTitle', { id: order.id }), `${order.product_name_snapshot} — ${order.price_snapshot} ${order.currency_label_snapshot}`, 'success');
}

async function confirmAndFulfillOrderById(client, guildId, orderId, confirmedByLabel) {
  const order = getShopOrder(orderId, guildId);
  if (!order) return { ok: false, reason: 'order_not_found' };

  const confirmed = confirmShopOrder(orderId, guildId, confirmedByLabel);
  if (!confirmed) return { ok: false, reason: 'not_pending', order };

  const product = order.product_id ? getShopProduct(order.product_id, guildId) : null;
  await fulfillOrder(client, guildId, order, product);

  if (order.channel_id) {
    const channel = await client.channels.fetch(order.channel_id).catch(() => null);
    if (channel) {
      const embed = new EmbedBuilder()
        .setColor(COLOR_SUCCESS)
        .setTitle(botT(guildId, 'shop.paidTitle'))
        .setDescription(botT(guildId, product?.reward_type === 'add_role' ? 'shop.confirmedByAuto' : 'shop.confirmedByManual', { by: confirmedByLabel }));
      applyGuildBranding(embed, guildId, { fallbackColor: COLOR_SUCCESS });
      await channel.send({ embeds: [embed] }).catch(() => {});
    }
  }

  return { ok: true, order, product };
}

async function handleStaffConfirm(interaction, orderId) {
  if (!isTicketStaff(interaction.member)) {
    return interaction.reply({ content: botT(interaction, 'shop.staffOnlyButton'), ephemeral: true });
  }
  const order = getShopOrder(orderId, interaction.guildId);
  if (!order) return interaction.reply({ content: botT(interaction, 'shop.orderNotFound'), ephemeral: true });

  const confirmed = confirmShopOrder(orderId, interaction.guildId, interaction.user.id);
  if (!confirmed) {
    return interaction.reply({ content: botT(interaction, 'shop.orderNotPendingNoDup'), ephemeral: true });
  }

  const product = order.product_id ? getShopProduct(order.product_id, interaction.guildId) : null;
  await fulfillOrder(interaction.client, interaction.guildId, order, product);

  const embed = new EmbedBuilder()
    .setColor(COLOR_SUCCESS)
    .setTitle(botT(interaction, 'shop.paidTitle'))
    .setDescription(botT(interaction, product?.reward_type === 'add_role' ? 'shop.confirmedByAuto' : 'shop.confirmedByManual', { by: `<@${interaction.user.id}>` }));
  applyGuildBranding(embed, interaction.guildId, { fallbackColor: COLOR_SUCCESS });

  await interaction.reply({ embeds: [embed] });
}

async function handleStaffCancel(interaction, orderId) {
  if (!isTicketStaff(interaction.member)) {
    return interaction.reply({ content: botT(interaction, 'shop.staffOnlyButton'), ephemeral: true });
  }
  const cancelled = cancelShopOrder(orderId, interaction.guildId);
  if (!cancelled) {
    return interaction.reply({ content: botT(interaction, 'shop.orderNotPending'), ephemeral: true });
  }
  await interaction.reply({ content: botT(interaction, 'shop.orderCancelled', { id: orderId, user: `<@${interaction.user.id}>` }) });
}

async function handleShopInteraction(interaction) {
  try {
    if (interaction.isStringSelectMenu() && interaction.customId === 'shop_select_product') {
      return await handleProductSelect(interaction);
    }
    if (interaction.isButton() && interaction.customId === 'shop_cancel') {
      return await interaction.update({ content: botT(interaction, 'shop.cancelled'), embeds: [], components: [] });
    }
    if (interaction.isButton() && interaction.customId.startsWith('shop_confirm_')) {
      const [idPart, codePart] = interaction.customId.replace('shop_confirm_', '').split('_');
      return await handlePurchaseConfirm(interaction, parseInt(idPart, 10), codePart || null);
    }
    if (interaction.isButton() && interaction.customId.startsWith('shop_coupon_')) {
      return await openCouponModal(interaction, parseInt(interaction.customId.replace('shop_coupon_', ''), 10));
    }
    if (interaction.isModalSubmit?.() && interaction.customId.startsWith('shop_couponmodal_')) {
      return await handleCouponSubmit(interaction, parseInt(interaction.customId.replace('shop_couponmodal_', ''), 10));
    }
    if (interaction.isButton() && interaction.customId.startsWith('shop_staffconfirm_')) {
      const orderId = parseInt(interaction.customId.replace('shop_staffconfirm_', ''), 10);
      return await handleStaffConfirm(interaction, orderId);
    }
    if (interaction.isButton() && interaction.customId.startsWith('shop_staffcancel_')) {
      const orderId = parseInt(interaction.customId.replace('shop_staffcancel_', ''), 10);
      return await handleStaffCancel(interaction, orderId);
    }
  } catch (err) {
    const errorId = logError('Shop', err, { guildId: interaction.guildId, customId: interaction.customId });
    const payload = { content: botT(interaction, 'shop.unexpectedError', { id: errorId }), ephemeral: true };
    if (interaction.deferred || interaction.replied) return interaction.followUp(payload).catch(() => {});
    return interaction.reply(payload).catch(() => {});
  }
}

module.exports = { showShop, handleShopInteraction, buildShopBrowseEmbed, confirmAndFulfillOrderById };
