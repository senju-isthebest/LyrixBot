const path = require('path');
const Database = require('better-sqlite3');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { handleProbotTransferMessage, DEFAULT_PROBOT_ID, requiredNetForPrice } = require('../utils/probotPayments');

const BANK = '333333333333333333';
const BUYER = '444444444444444444';

describe('shop + ProBot — طبقة قاعدة البيانات', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  const mkProduct = (guild = 'gA', extra = {}) => {
    const id = db.createShopProduct(guild, { name: 'VIP', price: 100, currency_label: 'ProBot Credits', enabled: true, probot_enabled: true, ...extra });
    return db.getShopProduct(id, guild);
  };

  describe('المنتجات', () => {
    test('probot_enabled يُحفظ ويُقرأ، والافتراضي 0', () => {
      expect(mkProduct('gA').probot_enabled).toBe(1);
      const plain = db.getShopProduct(db.createShopProduct('gA', { name: 'x', price: 1, enabled: true }), 'gA');
      expect(plain.probot_enabled).toBe(0);
    });
    test('update بدون الحقل (undefined) لا يصفّر القيمة الحالية', () => {
      const p = mkProduct('gA');
      db.updateShopProduct(p.id, 'gA', { name: 'VIP2', price: 100, enabled: true });
      expect(db.getShopProduct(p.id, 'gA').probot_enabled).toBe(1);
    });
    test('update صريح بـ false يعطّله (زر التبديل بالوحة يمرّر الحقل دائماً)', () => {
      const p = mkProduct('gA');
      db.updateShopProduct(p.id, 'gA', { name: 'VIP', price: 100, enabled: true, probot_enabled: false });
      expect(db.getShopProduct(p.id, 'gA').probot_enabled).toBe(0);
    });
  });

  describe('الطلبات وسجل التحويلات', () => {
    const mkOrder = (guild, channelId, probotRequired = 100) => {
      const product = mkProduct(guild);
      return db.createShopOrder(guild, { product, buyerUserId: BUYER, ticketId: 1, channelId, probotRequired });
    };

    test('createShopOrder يحفظ snapshot الكريديت المطلوب؛ الطلب العادي NULL', () => {
      const id = mkOrder('gA', 'c1', 100);
      expect(db.getShopOrder(id, 'gA').probot_required_snapshot).toBe(100);
      const plainId = db.createShopOrder('gA', { product: mkProduct('gA'), buyerUserId: BUYER, ticketId: 2, channelId: 'c2' });
      expect(db.getShopOrder(plainId, 'gA').probot_required_snapshot).toBeNull();
    });

    test('getShopOrderForProbotByChannel مقيّد بالسيرفر ويتجاهل الطلبات غير ProBot', () => {
      const id = mkOrder('gA', 'c1');
      expect(db.getShopOrderForProbotByChannel('c1', 'gA').id).toBe(id);
      expect(db.getShopOrderForProbotByChannel('c1', 'gB')).toBeUndefined();
      const plain = db.createShopOrder('gA', { product: mkProduct('gA'), buyerUserId: BUYER, ticketId: 3, channelId: 'c3' });
      expect(plain).toBeGreaterThan(0);
      expect(db.getShopOrderForProbotByChannel('c3', 'gA')).toBeUndefined();
    });

    test('recordShopProbotPayment: نفس message_id مرتين → الثانية false (UNIQUE)، والمجموع لا يتضاعف', () => {
      const id = mkOrder('gA', 'c1');
      const p = { messageId: '900000000000000001', payerUserId: BUYER, gross: 60, net: 57 };
      expect(db.recordShopProbotPayment('gA', id, p)).toBe(true);
      expect(db.recordShopProbotPayment('gA', id, p)).toBe(false);
      expect(db.getShopProbotPaidNet(id, 'gA')).toBe(57);
    });

    test('نفس رسالة التحويل لا تُستخدم لطلب آخر (replay عبر الطلبات)', () => {
      const a = mkOrder('gA', 'c1');
      const b = mkOrder('gA', 'c2');
      const p = { messageId: '900000000000000002', payerUserId: BUYER, gross: 100, net: 95 };
      expect(db.recordShopProbotPayment('gA', a, p)).toBe(true);
      expect(db.recordShopProbotPayment('gA', b, p)).toBe(false);
      expect(db.getShopProbotPaidNet(b, 'gA')).toBe(0);
    });

    test('المجموع يتراكم عبر دفعات ويعزل الطلبات والسيرفرات', () => {
      const a = mkOrder('gA', 'c1');
      const other = mkOrder('gB', 'c9');
      db.recordShopProbotPayment('gA', a, { messageId: '1', payerUserId: BUYER, gross: 60, net: 57 });
      db.recordShopProbotPayment('gA', a, { messageId: '2', payerUserId: BUYER, gross: 50, net: 47 });
      db.recordShopProbotPayment('gB', other, { messageId: '3', payerUserId: BUYER, gross: 100, net: 95 });
      expect(db.getShopProbotPaidNet(a, 'gA')).toBe(104);
      expect(db.getShopProbotPaidNet(a, 'gB')).toBe(0); // معرّف رقمي وحده ليس إثبات ملكية
      expect(db.getShopProbotPayments(a, 'gA')).toHaveLength(2);
    });
  });

  describe('الهجرة على قاعدة قديمة موجودة (forward-only، بدون فقد بيانات)', () => {
    test('قاعدة بدون الأعمدة/الجدول الجديد تُرقّى وتحتفظ بصفوفها', () => {
      const oldId = db.createShopProduct('gA', { name: 'قديم', price: 7, enabled: true });
      const raw = new Database(tmpPath);
      raw.exec('DROP TABLE shop_probot_payments');
      raw.exec('ALTER TABLE shop_products DROP COLUMN probot_enabled');
      raw.exec('ALTER TABLE shop_orders DROP COLUMN probot_required_snapshot');
      raw.close();

      process.env.DATABASE_PATH = tmpPath;
      jest.resetModules();
      const migrated = require('../utils/database');

      const old = migrated.getShopProduct(oldId, 'gA');
      expect(old.name).toBe('قديم');
      expect(old.probot_enabled).toBe(0);
      const orderId = migrated.createShopOrder('gA', { product: old, buyerUserId: BUYER, ticketId: 1, channelId: 'c1', probotRequired: 7 });
      expect(migrated.recordShopProbotPayment('gA', orderId, { messageId: 'm1', payerUserId: BUYER, gross: 8, net: 7 })).toBe(true);
    });

    test('إعادة تحميل database.js على قاعدة مهجّرة مسبقاً لا ترمي (idempotent)', () => {
      process.env.DATABASE_PATH = tmpPath;
      jest.resetModules();
      expect(() => require('../utils/database')).not.toThrow();
    });
  });

  describe('المعالج + قاعدة البيانات الحقيقية', () => {
    function wire(db, { payer = null } = {}) {
      const confirmCalls = [];
      const notifications = [];
      const deps = {
        getConfig: (g, k) => ({ PROBOT_BANK_USER_ID: BANK }[k]),
        getShopOrderForProbotByChannel: db.getShopOrderForProbotByChannel,
        recordShopProbotPayment: db.recordShopProbotPayment,
        getShopProbotPaidNet: db.getShopProbotPaidNet,
        queueDashboardNotification: (...a) => { notifications.push(a); },
        resolvePayerId: async () => payer,           // #credit أمر prefix: غالباً لا metadata
        resolveBuyerUsername: async () => 'ali',      // الهوية من اسم الدافع بنص الرسالة
        confirmAndFulfillOrderById: async (client, guildId, orderId, label) => {
          const ok = db.confirmShopOrder(orderId, guildId, label);
          if (ok) confirmCalls.push(orderId);
          return ok ? { ok: true } : { ok: false, reason: 'not_pending' };
        },
      };
      return { deps, confirmCalls, notifications };
    }
    const msg = (id, net, guild = 'gA', chan = 'c1') => ({
      id, guild: { id: guild }, channel: { id: chan, send: async () => {} },
      author: { id: DEFAULT_PROBOT_ID, bot: true }, content: `**:moneybag: | ali, has transferred \`$${net}\` to <@!${BANK}>**`, embeds: [],
    });
    const REQUIRED = requiredNetForPrice(100); // 95

    test('تدفق كامل: دفعتان + تكرار للرسالة → تأكيد واحد بالضبط والحالة confirmed', async () => {
      const product = mkProduct('gA');
      const orderId = db.createShopOrder('gA', { product, buyerUserId: BUYER, ticketId: 1, channelId: 'c1', probotRequired: REQUIRED });
      const { deps, confirmCalls } = wire(db);

      expect((await handleProbotTransferMessage(msg('m1', 47), {}, deps)).reason).toBe('partial_payment');
      expect((await handleProbotTransferMessage(msg('m2', 48), {}, deps)).reason).toBe('confirmed');
      expect((await handleProbotTransferMessage(msg('m2', 48), {}, deps)).reason).toBe('duplicate_message');
      expect(confirmCalls).toEqual([orderId]);
      expect(db.getShopOrder(orderId, 'gA').status).toBe('confirmed');
      expect(db.getShopOrder(orderId, 'gA').confirmed_by_user_id).toBe('ProBot (تلقائي)');
      expect(db.getShopProbotPaidNet(orderId, 'gA')).toBe(95);
    });

    test('تحويلان متزامنان (Promise.all) لا يؤكدان الطلب مرتين', async () => {
      const product = mkProduct('gA');
      const orderId = db.createShopOrder('gA', { product, buyerUserId: BUYER, ticketId: 1, channelId: 'c1', probotRequired: REQUIRED });
      const { deps, confirmCalls } = wire(db);
      await Promise.all([handleProbotTransferMessage(msg('a1', 95), {}, deps), handleProbotTransferMessage(msg('a2', 95), {}, deps)]);
      expect(confirmCalls).toEqual([orderId]);
    });

    test('تحويل بعد إلغاء الطلب: يُسجَّل + تنبيه orphan، الحالة تبقى cancelled', async () => {
      const product = mkProduct('gA');
      const orderId = db.createShopOrder('gA', { product, buyerUserId: BUYER, ticketId: 1, channelId: 'c1', probotRequired: REQUIRED });
      db.cancelShopOrder(orderId, 'gA');
      const { deps, notifications, confirmCalls } = wire(db);
      expect((await handleProbotTransferMessage(msg('late', 95), {}, deps)).reason).toBe('order_not_pending');
      expect(confirmCalls).toHaveLength(0);
      expect(db.getShopOrder(orderId, 'gA').status).toBe('cancelled');
      expect(db.getShopProbotPaidNet(orderId, 'gA')).toBe(95);
      expect(notifications.some((n) => n[1] === 'shop_probot_orphan')).toBe(true);
    });

    test('عزل السيرفرات: رسالة من سيرفر B بقناة طلب سيرفر A لا تؤكد ولا تسجّل شيئاً', async () => {
      const product = mkProduct('gA');
      const orderId = db.createShopOrder('gA', { product, buyerUserId: BUYER, ticketId: 1, channelId: 'c1', probotRequired: REQUIRED });
      const { deps, confirmCalls } = wire(db);
      const r = await handleProbotTransferMessage(msg('x1', 95, 'gB', 'c1'), {}, deps);
      expect(r.reason).toBe('no_probot_order_in_channel');
      expect(confirmCalls).toHaveLength(0);
      expect(db.getShopProbotPaidNet(orderId, 'gA')).toBe(0);
    });

    test('دافع باسم مختلف: لا يُسجَّل شيء ولا يُؤكَّد', async () => {
      const product = mkProduct('gA');
      const orderId = db.createShopOrder('gA', { product, buyerUserId: BUYER, ticketId: 1, channelId: 'c1', probotRequired: REQUIRED });
      const { deps, confirmCalls } = wire(db);
      const m = msg('n1', 95); m.content = m.content.replace('ali,', 'mallory,');
      expect((await handleProbotTransferMessage(m, {}, deps)).reason).toBe('payer_unverified');
      expect(confirmCalls).toHaveLength(0);
      expect(db.getShopProbotPaidNet(orderId, 'gA')).toBe(0);
    });
  });
});
