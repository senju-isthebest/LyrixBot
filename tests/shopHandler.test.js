const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('utils/shopHandler — تدفق الشراء والتأكيد (تفاعل وهمي واقعي)', () => {
  let db, tmpPath, shopHandler;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    jest.resetModules();
    shopHandler = require('../utils/shopHandler');
  });

  afterEach(() => cleanupTestDb(tmpPath));

  function makeGuild(overrides = {}) {
    const rolesCache = new Map();
    return {
      id: 'guildA',
      roles: { cache: rolesCache },
      members: { fetch: jest.fn().mockResolvedValue(null) },
      channels: { cache: new Map() },
      ...overrides,
    };
  }

  test('اختيار منتج غير موجود/محذوف يُرفض بأمان بدل رمي استثناء', async () => {
    const interaction = {
      isStringSelectMenu: () => true,
      isButton: () => false,
      customId: 'shop_select_product',
      guildId: 'guildA',
      values: ['99999'],
      reply: jest.fn().mockResolvedValue({}),
    };
    await shopHandler.handleShopInteraction(interaction);
    expect(interaction.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('ما عاد متوفر') }));
  });

  test('اختيار منتج نفد مخزونه يُرفض بأمان', async () => {
    const productId = db.createShopProduct('guildA', { name: 'محدود', price: 5, stock: 0, enabled: true });
    const interaction = {
      isStringSelectMenu: () => true, isButton: () => false,
      customId: 'shop_select_product', guildId: 'guildA', values: [String(productId)],
      reply: jest.fn().mockResolvedValue({}),
    };
    await shopHandler.handleShopInteraction(interaction);
    expect(interaction.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('نفد مخزون') }));
  });

  test('اختيار منتج صالح يعرض خطوة تأكيد (بلا فتح تذكرة بعد)', async () => {
    const productId = db.createShopProduct('guildA', { name: 'رتبة VIP', price: 5, currency_label: 'USD', enabled: true });
    const interaction = {
      isStringSelectMenu: () => true, isButton: () => false,
      customId: 'shop_select_product', guildId: 'guildA', values: [String(productId)],
      reply: jest.fn().mockResolvedValue({}),
    };
    await shopHandler.handleShopInteraction(interaction);
    expect(interaction.reply).toHaveBeenCalledTimes(1);
    const arg = interaction.reply.mock.calls[0][0];
    expect(arg.ephemeral).toBe(true);
    expect(arg.components).toHaveLength(1); // زر تأكيد/إلغاء فقط
  });

  test('تأكيد طاقم على طلب معلّق: يمنح الرتبة، ويرفض تكرار التنفيذ لو انضغط مرتين', async () => {
    const roleId = 'role123';
    const productId = db.createShopProduct('guildA', {
      name: 'رتبة ذهبية', price: 10, currency_label: 'USD', reward_type: 'add_role', reward_role_id: roleId, enabled: true,
    });
    const product = db.getShopProduct(productId, 'guildA');
    const orderId = db.createShopOrder('guildA', { product, buyerUserId: 'buyer1', ticketId: 1, channelId: 'chan1' });

    const addRoleMock = jest.fn().mockResolvedValue({});
    const guild = makeGuild({
      roles: { cache: new Map([[roleId, { id: roleId }]]) },
      members: { fetch: jest.fn().mockResolvedValue({ roles: { add: addRoleMock } }) },
    });

    const staffMember = { id: 'staff1', guild, permissions: { has: () => true }, roles: { cache: new Map() } };
    const client = { guilds: { cache: new Map([['guildA', guild]]) } };
    const interaction1 = {
      isButton: () => true, isStringSelectMenu: () => false,
      customId: `shop_staffconfirm_${orderId}`, guildId: 'guildA', guild, client,
      member: staffMember, user: { id: 'staff1' },
      reply: jest.fn().mockResolvedValue({}),
    };

    await shopHandler.handleShopInteraction(interaction1);

    expect(addRoleMock).toHaveBeenCalledTimes(1);
    expect(interaction1.reply).toHaveBeenCalledWith(expect.objectContaining({
      embeds: expect.arrayContaining([expect.anything()]),
    }));
    expect(db.getShopOrder(orderId, 'guildA').status).toBe('confirmed');

    const interaction2 = {
      isButton: () => true, isStringSelectMenu: () => false,
      customId: `shop_staffconfirm_${orderId}`, guildId: 'guildA', guild, client,
      member: staffMember, user: { id: 'staff2' },
      reply: jest.fn().mockResolvedValue({}),
    };
    await shopHandler.handleShopInteraction(interaction2);

    expect(addRoleMock).toHaveBeenCalledTimes(1); // لسا مرة وحدة فقط
    expect(interaction2.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('ما صار أي تكرار') }));
  });

  test('عضو عادي (مو طاقم تذاكر) ما يقدر يضغط زر تأكيد الدفع', async () => {
    const productId = db.createShopProduct('guildA', { name: 'منتج', price: 1, enabled: true });
    const product = db.getShopProduct(productId, 'guildA');
    const orderId = db.createShopOrder('guildA', { product, buyerUserId: 'buyer1' });

    const guild = makeGuild();
    const nonStaffMember = { id: 'randomUser', guild, permissions: { has: () => false }, roles: { cache: new Map() } };
    const interaction = {
      isButton: () => true, isStringSelectMenu: () => false,
      customId: `shop_staffconfirm_${orderId}`, guildId: 'guildA', guild,
      member: nonStaffMember, user: { id: 'randomUser' },
      reply: jest.fn().mockResolvedValue({}),
    };

    await shopHandler.handleShopInteraction(interaction);

    expect(interaction.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('طاقم التذاكر فقط') }));
    expect(db.getShopOrder(orderId, 'guildA').status).toBe('pending'); // ما تأكّد
  });

  test('منتج بلا reward_type=add_role: التأكيد ينجح بدون محاولة منح رتبة (تسليم يدوي)', async () => {
    const productId = db.createShopProduct('guildA', { name: 'خدمة يدوية', price: 20, reward_type: 'manual', enabled: true });
    const product = db.getShopProduct(productId, 'guildA');
    const orderId = db.createShopOrder('guildA', { product, buyerUserId: 'buyer1' });

    const guild = makeGuild();
    const staffMember = { id: 'staff1', guild, permissions: { has: () => true }, roles: { cache: new Map() } };
    const client = { guilds: { cache: new Map([['guildA', guild]]) } };
    const interaction = {
      isButton: () => true, isStringSelectMenu: () => false,
      customId: `shop_staffconfirm_${orderId}`, guildId: 'guildA', guild, client,
      member: staffMember, user: { id: 'staff1' },
      reply: jest.fn().mockResolvedValue({}),
    };

    await shopHandler.handleShopInteraction(interaction);
    expect(guild.members.fetch).not.toHaveBeenCalled(); // ما حاول يجيب العضو أصلاً
    expect(db.getShopOrder(orderId, 'guildA').status).toBe('confirmed');
  });

  test('confirmAndFulfillOrderById: يستخدمها معالج webhook مستقبلاً — تعمل بمعزل عن أي interaction ديسكورد', async () => {
    const roleId = 'roleXYZ';
    const productId = db.createShopProduct('guildA', { name: 'رتبة', price: 5, reward_type: 'add_role', reward_role_id: roleId, enabled: true });
    const product = db.getShopProduct(productId, 'guildA');
    const orderId = db.createShopOrder('guildA', { product, buyerUserId: 'buyer1', channelId: 'chan1' });

    const addRoleMock = jest.fn().mockResolvedValue({});
    const sendMock = jest.fn().mockResolvedValue({});
    const guild = makeGuild({
      roles: { cache: new Map([[roleId, { id: roleId }]]) },
      members: { fetch: jest.fn().mockResolvedValue({ roles: { add: addRoleMock } }) },
    });
    const client = {
      guilds: { cache: new Map([['guildA', guild]]) },
      channels: { fetch: jest.fn().mockResolvedValue({ send: sendMock }) },
    };

    const result = await shopHandler.confirmAndFulfillOrderById(client, 'guildA', orderId, 'PayPal (تلقائي)');

    expect(result.ok).toBe(true);
    expect(addRoleMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledTimes(1); // رسالة تأكيد بروم التذكرة
    expect(db.getShopOrder(orderId, 'guildA').status).toBe('confirmed');
    expect(db.getShopOrder(orderId, 'guildA').confirmed_by_user_id).toBe('PayPal (تلقائي)');

    const result2 = await shopHandler.confirmAndFulfillOrderById(client, 'guildA', orderId, 'PayPal (تلقائي)');
    expect(result2.ok).toBe(false);
    expect(result2.reason).toBe('not_pending');
    expect(addRoleMock).toHaveBeenCalledTimes(1); // لسا مرة وحدة
  });

  test('confirmAndFulfillOrderById: طلب غير موجود يرجع ok:false بسبب واضح', async () => {
    const client = { guilds: { cache: new Map() }, channels: { fetch: jest.fn() } };
    const result = await shopHandler.confirmAndFulfillOrderById(client, 'guildA', 999999, 'x');
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('order_not_found');
  });
});
