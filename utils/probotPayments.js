'use strict';

const DEFAULT_PROBOT_ID = '282859044593598464';
const TAX_PERCENT = 5;
const MAX_REASONABLE_AMOUNT = 1e12;
const SNOWFLAKE_RE = /^\d{15,25}$/;

function netAfterTax(gross) {
  if (!Number.isInteger(gross) || gross <= 0) return 0;
  return gross === 1 ? 1 : Math.floor((gross * (100 - TAX_PERCENT)) / 100);
}

/** أصغر مبلغ يرسله العضو (#credit) ليصل صافي ≥ net. */
function grossRequiredForNet(net) {
  if (!Number.isInteger(net) || net <= 0) return 0;
  if (net === 1) return 1;
  let g = Math.ceil((net * 100) / (100 - TAX_PERCENT));
  while (netAfterTax(g) < net) g += 1;
  while (g > 1 && netAfterTax(g - 1) >= net) g -= 1;
  return g;
}

function requiredNetForPrice(price) {
  const gross = Math.ceil(Number(price));
  return Number.isFinite(gross) && gross >= 1 ? netAfterTax(gross) : 0;
}

const TRANSFER_PATTERNS = [
  /^(?:[^|\n]*\|\s*)?([^\n]+?),\s*has\s+transferred\s+`?\s*\$\s*([\d,]+)\s*`?\s+to\s+<@!?(\d{15,25})>[\s.!*_]*$/i,
];

function parseProbotTransfer(text) {
  if (typeof text !== 'string' || !text) return null;
  const clean = text.replace(/\*\*|__/g, '').trim();
  for (const re of TRANSFER_PATTERNS) {
    const m = re.exec(clean);
    if (!m) continue;
    const net = parseInt(m[2].replace(/,/g, ''), 10);
    if (!Number.isSafeInteger(net) || net <= 0 || net > MAX_REASONABLE_AMOUNT) return null;
    return { net, recipientId: m[3], payerName: m[1].trim() };
  }
  return null;
}

function messageText(message) {
  const parts = [message.content || ''];
  for (const e of message.embeds || []) {
    if (e?.description) parts.push(e.description);
    if (e?.title) parts.push(e.title);
  }
  return parts.join('\n');
}

async function resolvePayerId(message) {
  const fromInteraction = message.interactionMetadata?.user?.id || message.interaction?.user?.id;
  if (fromInteraction) return fromInteraction;
  if (message.reference?.messageId && typeof message.fetchReference === 'function') {
    const ref = await message.fetchReference().catch(() => null);
    if (ref && ref.author && !ref.author.bot) return ref.author.id;
  }
  return null;
}

async function resolveBuyerUsername(message, buyerId) {
  const cached = message.guild?.members?.cache?.get(buyerId)?.user?.username;
  if (cached) return cached;
  const user = await message.client?.users?.fetch(buyerId).catch(() => null);
  return user?.username || null;
}

function defaultDeps() {
  const database = require('./database');
  return {
    getConfig: require('./configResolver').getConfig,
    getShopOrderForProbotByChannel: database.getShopOrderForProbotByChannel,
    recordShopProbotPayment: database.recordShopProbotPayment,
    getShopProbotPaidNet: database.getShopProbotPaidNet,
    queueDashboardNotification: database.queueDashboardNotification,
    resolvePayerId,
    resolveBuyerUsername,
    confirmAndFulfillOrderById: (...a) => require('./shopHandler').confirmAndFulfillOrderById(...a),
  };
}

function getProbotBankId(guildId, getConfig = require('./configResolver').getConfig) {
  const v = String(getConfig(guildId, 'PROBOT_BANK_USER_ID') || '').trim();
  return SNOWFLAKE_RE.test(v) ? v : null;
}

function getProbotBotIds(guildId, getConfig = require('./configResolver').getConfig) {
  const ids = String(getConfig(guildId, 'PROBOT_BOT_ID') || '').split(',').map((x) => x.trim()).filter((x) => SNOWFLAKE_RE.test(x));
  return ids.length ? ids : [DEFAULT_PROBOT_ID];
}

async function say(message, content) {
  await message.channel.send({ content, allowedMentions: { parse: [] } }).catch(() => {});
}

async function verifyPayer(message, order, parsed, d) {
  const strong = await d.resolvePayerId(message);
  if (strong) return { ok: strong === order.buyer_user_id, via: 'metadata', payerId: strong };
  const buyerName = await d.resolveBuyerUsername(message, order.buyer_user_id);
  if (buyerName && parsed.payerName === buyerName) return { ok: true, via: 'username', payerId: order.buyer_user_id };
  return { ok: false, via: 'none', payerId: null };
}

async function handleProbotTransferMessage(message, client, deps) {
  if (!message.guild || !message.author?.bot) return { handled: false, reason: 'not_guild_bot_message' };
  const guildId = message.guild.id;
  const d = deps || defaultDeps();

  if (!getProbotBotIds(guildId, d.getConfig).includes(message.author.id)) return { handled: false, reason: 'not_probot' };

  const bankId = getProbotBankId(guildId, d.getConfig);
  if (!bankId) return { handled: false, reason: 'gateway_not_configured' };

  const parsed = parseProbotTransfer(messageText(message));
  if (!parsed) return { handled: false, reason: 'not_a_transfer' };

  const order = d.getShopOrderForProbotByChannel(message.channel.id, guildId);
  if (!order) return { handled: false, reason: 'no_probot_order_in_channel' };

  if (parsed.recipientId !== bankId) return { handled: false, reason: 'wrong_recipient' };

  const payer = await verifyPayer(message, order, parsed, d);
  if (!payer.ok) {
    await say(message, '⚠️ رصدت تحويل ProBot لكن ما قدرت أتأكد إنه من صاحب الطلب — موظف بيراجعه ويؤكد يدوياً.');
    return { handled: false, reason: 'payer_unverified' };
  }

  const net = parsed.net;
  const inserted = d.recordShopProbotPayment(guildId, order.id, {
    messageId: message.id, payerUserId: payer.payerId, gross: grossRequiredForNet(net), net,
  });
  if (!inserted) return { handled: false, reason: 'duplicate_message' };

  if (order.status !== 'pending') {
    d.queueDashboardNotification(guildId, 'shop_probot_orphan', `⚠️ تحويل ProBot لطلب #${order.id} (${order.status})`,
      `وصل صافي ${net} من <@${payer.payerId}> لطلب حالته "${order.status}" — راجع الاسترجاع يدوياً.`, 'warning');
    await say(message, `⚠️ الطلب #${order.id} ما عاد معلّقاً (${order.status}) — الطاقم راح يراجع التحويل.`);
    return { handled: true, reason: 'order_not_pending' };
  }

  const required = order.probot_required_snapshot;
  const paidNet = d.getShopProbotPaidNet(order.id, guildId);
  if (paidNet < required) {
    const stillNet = required - paidNet;
    await say(message, `💳 وصلني تحويل (صافي ${net}). المتبقي للطلب #${order.id}: صافي **${stillNet}** — أرسل \`#credit ${bankId} ${grossRequiredForNet(stillNet)}\` كحد أدنى.`);
    return { handled: true, reason: 'partial_payment', paidNet, required };
  }

  const result = await d.confirmAndFulfillOrderById(client, guildId, order.id, 'ProBot (تلقائي)');
  if (!result.ok) {
    d.queueDashboardNotification(guildId, 'shop_probot_orphan', `⚠️ تحويل ProBot لطلب #${order.id} (${result.reason})`,
      `سُجّل دفع صافي ${paidNet} من <@${payer.payerId}> لكن تعذّر إكمال الطلب (${result.reason}).`, 'warning');
    return { handled: true, reason: result.reason };
  }
  if (paidNet > required) {
    d.queueDashboardNotification(guildId, 'shop_probot_overpaid', `ℹ️ دفع زائد بطلب #${order.id}`,
      `المطلوب صافي ${required} وتم دفع ${paidNet} من <@${payer.payerId}> — الزيادة ${paidNet - required} (لا استرجاع تلقائي).`, 'info');
  }
  return { handled: true, reason: 'confirmed', paidNet, required };
}

module.exports = {
  DEFAULT_PROBOT_ID, TAX_PERCENT, TRANSFER_PATTERNS,
  netAfterTax, grossRequiredForNet, requiredNetForPrice, parseProbotTransfer,
  resolvePayerId, resolveBuyerUsername, getProbotBankId, getProbotBotIds,
  handleProbotTransferMessage,
};
