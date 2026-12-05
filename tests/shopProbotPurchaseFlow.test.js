const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const BANK = '333333333333333333';

function chainable() {
  const proxy = new Proxy(function () {}, { get: (t, p) => (p === 'then' ? undefined : () => proxy) });
  return proxy;
}
const discordStub = () => new Proxy({}, {
  get: (_, name) => {
    if (name === 'ButtonStyle') return { Primary: 1, Secondary: 2, Success: 3, Danger: 4, Link: 5 };
    if (name === 'PermissionFlagsBits') return {};
    return function Builder() { return chainable(); };
  },
});

describe('handlePurchaseConfirm + ProBot', () => {
  let db, tmpPath, handleShopInteraction, openTicket, sent, setConfig;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    sent = [];
    openTicket = jest.fn(async () => ({ ticketId: 1, channel: { id: 'chan-1', send: jest.fn(async (p) => { sent.push(p); }) } }));
    jest.doMock('discord.js', discordStub);
    jest.doMock('../utils/ticketHandler', () => ({ openTicket, isTicketStaff: () => false }));
    jest.doMock('../utils/paypalClient', () => ({}));
    jest.doMock('../utils/guildBranding', () => ({ applyGuildBranding: () => {} }));
    ({ handleShopInteraction } = require('../utils/shopHandler'));
    ({ setConfig } = require('../utils/configResolver'));
  });
  afterEach(() => cleanupTestDb(tmpPath));

  const interaction = (guildId = 'gA') => ({ guildId, user: { id: '444444444444444444', toString: () => '<@444444444444444444>' }, reply: jest.fn(async () => {}), isButton: () => true, isStringSelectMenu: () => false });
  const handlePurchaseConfirm = (i, productId) => handleShopInteraction(Object.assign(i, { customId: `shop_confirm_${productId}` }));
  const mk = (extra = {}) => db.createShopProduct('gA', { name: 'VIP', price: 100, currency_label: 'ProBot Credits', enabled: true, probot_enabled: true, ...extra });

  test('منتج ProBot + حساب مضبوط: التذكرة تعرض أمر #credit بسعر المنتج والطلب يحفظ الصافي المطلوب (بعد ضريبة ProBot)', async () => {
    setConfig('gA', 'PROBOT_BANK_USER_ID', BANK);
    const pid = mk();
    await handlePurchaseConfirm(interaction(), pid);
    const extra = openTicket.mock.calls[0][2].embedExtra;
    const field = extra.find((f) => f.name.includes('ProBot'));
    expect(field).toBeDefined();
    expect(field.value).toContain(`#credit ${BANK} 100`); // نفس صيغة المستودع المرجعي: #credit <recipient> <price>
    const order = db.getShopOrderForProbotByChannel('chan-1', 'gA');
    expect(order.probot_required_snapshot).toBe(95); // ProBot يعرض الصافي: floor(100 × 0.95)
    expect(order.status).toBe('pending'); // لا يُؤكَّد إلا برصد التحويل فعلاً
  });

  test('منتج ProBot لكن السيرفر لم يضبط حساب الاستلام → مسار يدوي عادي (لا حقل، لا snapshot)', async () => {
    await handlePurchaseConfirm(interaction(), mk());
    expect(openTicket.mock.calls[0][2].embedExtra.find((f) => f.name.includes('ProBot'))).toBeUndefined();
    expect(db.getShopOrderForProbotByChannel('chan-1', 'gA')).toBeUndefined();
  });

  test('عزل السيرفرات: حساب مضبوط بسيرفر B لا يفعّل ProBot بسيرفر A', async () => {
    setConfig('gB', 'PROBOT_BANK_USER_ID', BANK);
    await handlePurchaseConfirm(interaction('gA'), mk());
    expect(db.getShopOrderForProbotByChannel('chan-1', 'gA')).toBeUndefined();
  });

  test('حساب غير صالح (ليس snowflake) → معطّل', async () => {
    setConfig('gA', 'PROBOT_BANK_USER_ID', 'my-bank');
    await handlePurchaseConfirm(interaction(), mk());
    expect(db.getShopOrderForProbotByChannel('chan-1', 'gA')).toBeUndefined();
  });

  test('منتج غير معلَّم بـ ProBot رغم ضبط الحساب → يدوي', async () => {
    setConfig('gA', 'PROBOT_BANK_USER_ID', BANK);
    await handlePurchaseConfirm(interaction(), mk({ probot_enabled: false }));
    expect(db.getShopOrderForProbotByChannel('chan-1', 'gA')).toBeUndefined();
  });

  test('سعر كسري يُقرَّب للأعلى (لا نقبل أقل من السعر)، سعر 1 بلا ضريبة، وسعر 0 (مجاني) يبقى يدوياً', async () => {
    setConfig('gA', 'PROBOT_BANK_USER_ID', BANK);
    await handlePurchaseConfirm(interaction(), mk({ price: 99.2 }));
    const f = openTicket.mock.calls[0][2].embedExtra.find((x) => x.name.includes('ProBot'));
    expect(f.value).toContain(`#credit ${BANK} 100`); // ceil(99.2)
    expect(db.getShopOrderForProbotByChannel('chan-1', 'gA').probot_required_snapshot).toBe(95);
    openTicket.mockImplementation(async () => ({ ticketId: 2, channel: { id: 'chan-2', send: jest.fn(async () => {}) } }));
    await handlePurchaseConfirm(interaction(), mk({ price: 0.4 }));
    expect(db.getShopOrderForProbotByChannel('chan-2', 'gA').probot_required_snapshot).toBe(1);
    openTicket.mockImplementation(async () => ({ ticketId: 3, channel: { id: 'chan-3', send: jest.fn(async () => {}) } }));
    await handlePurchaseConfirm(interaction(), mk({ price: 0 }));
    expect(db.getShopOrderForProbotByChannel('chan-3', 'gA')).toBeUndefined();
  });
});
