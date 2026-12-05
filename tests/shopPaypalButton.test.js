jest.mock('../utils/ticketHandler');
jest.mock('../utils/paypalClient');

const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('utils/shopHandler — زر "ادفع عبر PayPal" بتذكرة الشراء', () => {
  let db, tmpPath, shopHandler, ticketHandler, paypal;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    ticketHandler = require('../utils/ticketHandler');
    paypal = require('../utils/paypalClient');
    ticketHandler.isTicketStaff.mockReturnValue(true);
    shopHandler = require('../utils/shopHandler');
  });

  afterEach(() => cleanupTestDb(tmpPath));

  function makeInteraction(productId) {
    const sendMock = jest.fn().mockResolvedValue({});
    const channel = { id: 'chan1', send: sendMock };
    ticketHandler.openTicket.mockResolvedValue({ ticketId: 7, channel });
    return {
      isButton: () => true, isStringSelectMenu: () => false,
      customId: `shop_confirm_${productId}`, guildId: 'guildA',
      user: { id: 'buyer1' },
      reply: jest.fn().mockResolvedValue({}),
      sendMock,
    };
  }

  test('PayPal غير مُعَدّ إطلاقاً لهذا السيرفر — الطلب ينجح بلا أي زر PayPal، ولا يستدعي paypal.createOrder', async () => {
    const productId = db.createShopProduct('guildA', { name: 'رتبة', price: 5, currency_label: 'USD', enabled: true });
    const interaction = makeInteraction(productId);

    await shopHandler.handleShopInteraction(interaction);

    expect(paypal.createOrder).not.toHaveBeenCalled();
    expect(interaction.sendMock).toHaveBeenCalledTimes(1);
    const sentPayload = interaction.sendMock.mock.calls[0][0];
    expect(sentPayload.components).toHaveLength(1); // فقط صف تأكيد/إلغاء الموظف، بلا صف PayPal
  });

  test('عملة المنتج ليست كود ISO تدعمه PayPal (مثل Robux) — ما يحاول ينشئ طلب PayPal حتى لو PayPal مفعّل', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'cid', client_secret: 'secret', webhook_id: 'WH-1', mode: 'live', enabled: true });
    const productId = db.createShopProduct('guildA', { name: 'رتبة', price: 500, currency_label: 'Robux', enabled: true });
    const interaction = makeInteraction(productId);

    await shopHandler.handleShopInteraction(interaction);

    expect(paypal.createOrder).not.toHaveBeenCalled();
  });

  test('PayPal مفعّل + عملة USD: ينشئ طلب PayPal فعلياً ويضيف زر رابط الدفع', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'cid', client_secret: 'secret', webhook_id: 'WH-1', mode: 'live', enabled: true });
    const productId = db.createShopProduct('guildA', { name: 'رتبة VIP', price: 5, currency_label: 'USD', enabled: true });
    paypal.createOrder.mockResolvedValue({ id: 'PAYPAL-ORDER-1', approveUrl: 'https://paypal.com/checkoutnow?token=PAYPAL-ORDER-1' });

    const interaction = makeInteraction(productId);
    await shopHandler.handleShopInteraction(interaction);

    expect(paypal.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ clientId: 'cid' }),
      expect.objectContaining({ amount: 5, currencyCode: 'USD' }),
    );
    const sentPayload = interaction.sendMock.mock.calls[0][0];
    expect(sentPayload.components).toHaveLength(2); // صف PayPal + صف تأكيد الموظف

    const order = db.getShopOrders('guildA', { limit: 1 })[0];
    expect(order.paypal_order_id).toBe('PAYPAL-ORDER-1');
  });

  test('فشل إنشاء طلب PayPal (خطأ شبكة مثلاً) لا يكسر عملية الشراء — يكمل بالتأكيد اليدوي فقط', async () => {
    db.setPaymentGateway('guildA', 'paypal', { client_id: 'cid', client_secret: 'secret', webhook_id: 'WH-1', mode: 'live', enabled: true });
    const productId = db.createShopProduct('guildA', { name: 'رتبة', price: 5, currency_label: 'USD', enabled: true });
    paypal.createOrder.mockRejectedValue(new Error('PayPal API unreachable'));

    const interaction = makeInteraction(productId);
    await shopHandler.handleShopInteraction(interaction);

    expect(interaction.sendMock).toHaveBeenCalledTimes(1); // التذكرة انفتحت وانرسلت الرسالة برضو
    const sentPayload = interaction.sendMock.mock.calls[0][0];
    expect(sentPayload.components).toHaveLength(1); // بس بدون زر PayPal
  });
});
