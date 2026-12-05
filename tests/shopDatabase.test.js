const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('utils/database — نظام المتجر (shop) طبقة قاعدة البيانات', () => {
  let db, tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('إنشاء منتج وقراءته يرجع نفس البيانات', () => {
    const id = db.createShopProduct('guildA', {
      name: 'رتبة VIP', description: 'وصول مميز', price: 5, currency_label: 'USD',
      payment_instructions: 'PayPal: owner@example.com', reward_type: 'add_role', reward_role_id: 'role123',
      stock: null, enabled: true,
    });
    const product = db.getShopProduct(id, 'guildA');
    expect(product.name).toBe('رتبة VIP');
    expect(product.price).toBe(5);
    expect(product.reward_role_id).toBe('role123');
    expect(product.stock).toBeNull();
  });

  test('منتجات معطّلة تُستثنى مع onlyEnabled:true', () => {
    db.createShopProduct('guildA', { name: 'مفعّل', price: 1, enabled: true });
    db.createShopProduct('guildA', { name: 'معطّل', price: 1, enabled: false });
    const enabledOnly = db.getShopProducts('guildA', { onlyEnabled: true });
    expect(enabledOnly.map((p) => p.name)).toEqual(['مفعّل']);
    expect(db.getShopProducts('guildA')).toHaveLength(2);
  });

  test('منتجات سيرفر لا تظهر لسيرفر آخر (عزل حسب guildId)', () => {
    db.createShopProduct('guildA', { name: 'منتج أ', price: 1 });
    db.createShopProduct('guildB', { name: 'منتج ب', price: 1 });
    expect(db.getShopProducts('guildA')).toHaveLength(1);
    expect(db.getShopProducts('guildB')).toHaveLength(1);
  });

  test('تعديل منتج لسيرفر آخر (guildId خطأ) يفشل بأمان بدل التعديل عبر السيرفرات', () => {
    const id = db.createShopProduct('guildA', { name: 'منتج', price: 1 });
    const result = db.updateShopProduct(id, 'guildB', { name: 'مُخترَق', price: 999 });
    expect(result).toBe(false);
    expect(db.getShopProduct(id, 'guildA').name).toBe('منتج'); // ما تغيّر
  });

  test('حذف منتج لسيرفر آخر يفشل بأمان', () => {
    const id = db.createShopProduct('guildA', { name: 'منتج', price: 1 });
    expect(db.deleteShopProduct(id, 'guildB')).toBe(false);
    expect(db.getShopProduct(id, 'guildA')).toBeTruthy();
  });

  test('إنشاء طلب يأخذ لقطة (snapshot) من اسم/سعر المنتج وقت الشراء', () => {
    const productId = db.createShopProduct('guildA', { name: 'رتبة ذهبية', price: 10, currency_label: 'EUR' });
    const product = db.getShopProduct(productId, 'guildA');
    const orderId = db.createShopOrder('guildA', { product, buyerUserId: 'user1', ticketId: 42, channelId: 'chan1' });

    db.updateShopProduct(productId, 'guildA', { name: 'اسم جديد كلياً', price: 999, currency_label: 'USD' });

    const order = db.getShopOrder(orderId, 'guildA');
    expect(order.product_name_snapshot).toBe('رتبة ذهبية');
    expect(order.price_snapshot).toBe(10);
    expect(order.currency_label_snapshot).toBe('EUR');
    expect(order.status).toBe('pending');
  });

  test('تأكيد طلب معلّق ينجح مرة واحدة فقط — الضغط مرتين لا يُنفّذ الجائزة مرتين', () => {
    const product = db.getShopProduct(db.createShopProduct('guildA', { name: 'x', price: 1 }), 'guildA');
    const orderId = db.createShopOrder('guildA', { product, buyerUserId: 'user1' });

    const firstConfirm = db.confirmShopOrder(orderId, 'guildA', 'staff1');
    const secondConfirm = db.confirmShopOrder(orderId, 'guildA', 'staff2');

    expect(firstConfirm).toBe(true);
    expect(secondConfirm).toBe(false);
    expect(db.getShopOrder(orderId, 'guildA').confirmed_by_user_id).toBe('staff1');
  });

  test('إلغاء طلب مؤكَّد مسبقاً لا يغيّر حالته (يبقى confirmed)', () => {
    const product = db.getShopProduct(db.createShopProduct('guildA', { name: 'x', price: 1 }), 'guildA');
    const orderId = db.createShopOrder('guildA', { product, buyerUserId: 'user1' });
    db.confirmShopOrder(orderId, 'guildA', 'staff1');

    const cancelled = db.cancelShopOrder(orderId, 'guildA');
    expect(cancelled).toBe(false);
    expect(db.getShopOrder(orderId, 'guildA').status).toBe('confirmed');
  });

  test('إحصائيات المتجر: الإيرادات مجمّعة حسب العملة، لا مجموع واحد مضلِّل', () => {
    const usdProduct = db.getShopProduct(db.createShopProduct('guildA', { name: 'usd item', price: 10, currency_label: 'USD' }), 'guildA');
    const eurProduct = db.getShopProduct(db.createShopProduct('guildA', { name: 'eur item', price: 20, currency_label: 'EUR' }), 'guildA');

    const order1 = db.createShopOrder('guildA', { product: usdProduct, buyerUserId: 'u1' });
    const order2 = db.createShopOrder('guildA', { product: eurProduct, buyerUserId: 'u2' });
    const order3 = db.createShopOrder('guildA', { product: usdProduct, buyerUserId: 'u3' }); // يبقى pending

    db.confirmShopOrder(order1, 'guildA', 'staff1');
    db.confirmShopOrder(order2, 'guildA', 'staff1');

    const stats = db.getShopStats('guildA');
    expect(stats.confirmedCount).toBe(2);
    expect(stats.pendingCount).toBe(1);
    const usdRow = stats.revenueByCurrency.find((r) => r.currency === 'USD');
    const eurRow = stats.revenueByCurrency.find((r) => r.currency === 'EUR');
    expect(usdRow.total).toBe(10);
    expect(eurRow.total).toBe(20);
  });

  test('تنقيص المخزون: يتوقف عند 0 ولا يصير سالباً', () => {
    const id = db.createShopProduct('guildA', { name: 'محدود', price: 1, stock: 1 });
    db.decrementShopProductStock(id, 'guildA');
    expect(db.getShopProduct(id, 'guildA').stock).toBe(0);
    db.decrementShopProductStock(id, 'guildA'); // يحاول ينقص تحت 0
    expect(db.getShopProduct(id, 'guildA').stock).toBe(0); // ما صار -1
  });
});
