const {
  netAfterTax, grossRequiredForNet, requiredNetForPrice, parseProbotTransfer, getProbotBankId, getProbotBotIds,
  handleProbotTransferMessage, DEFAULT_PROBOT_ID,
} = require('../utils/probotPayments');

const GUILD = '111111111111111111';
const CHAN = '222222222222222222';
const BANK = '333333333333333333';
const BUYER = '444444444444444444';
const PROBOT = DEFAULT_PROBOT_ID;
const line = (name, amount, recipient = BANK) => `**:moneybag: | ${name}, has transferred \`$${amount}\` to <@!${recipient}>**`;

describe('حساب الضريبة — مطابق لمعادلة المستودع المرجعي', () => {
  test('netAfterTax: 5% للأسفل، والمبلغ 1 بلا ضريبة', () => {
    expect(netAfterTax(100)).toBe(95);
    expect(netAfterTax(1)).toBe(1);
    expect(netAfterTax(2)).toBe(1);
    expect(netAfterTax(3)).toBe(2);
    expect(netAfterTax(20)).toBe(19);
    expect(netAfterTax(0)).toBe(0);
    expect(netAfterTax(-5)).toBe(0);
    expect(netAfterTax(1.5)).toBe(0);
  });
  test('تطابق تام مع expectedAmount بالمرجع لكل الأسعار 1..20000', () => {
    for (let p = 1; p <= 20000; p++) {
      const reference = p === 1 ? 1 : Math.floor(p * 0.95);
      if (netAfterTax(p) !== reference) throw new Error(`mismatch at ${p}: ${netAfterTax(p)} vs ${reference}`);
    }
  });
  test('grossRequiredForNet: أصغر مبلغ يعطي صافي ≥ المطلوب (فحص شامل 1..2000)', () => {
    for (let net = 1; net <= 2000; net++) {
      const g = grossRequiredForNet(net);
      expect(netAfterTax(g)).toBeGreaterThanOrEqual(net);
      if (g > 1) expect(netAfterTax(g - 1)).toBeLessThan(net);
    }
  });
  test('grossRequiredForNet: مدخلات غير صالحة → 0', () => {
    expect(grossRequiredForNet(0)).toBe(0);
    expect(grossRequiredForNet(-5)).toBe(0);
    expect(grossRequiredForNet(1.5)).toBe(0);
  });
  test('requiredNetForPrice: سعر المنتج = المرسَل (يُقرَّب للأعلى) والمطلوب = صافيه', () => {
    expect(requiredNetForPrice(100)).toBe(95);
    expect(requiredNetForPrice(1)).toBe(1);
    expect(requiredNetForPrice(99.2)).toBe(95);
    expect(requiredNetForPrice(0.4)).toBe(1);
    expect(requiredNetForPrice(0)).toBe(0);
    expect(requiredNetForPrice('abc')).toBe(0);
    expect(requiredNetForPrice(-3)).toBe(0);
  });
});

describe('parseProbotTransfer', () => {
  test('الصيغة المتوقعة: يُستخرج الصافي والمستلم واسم الدافع', () => {
    expect(parseProbotTransfer(line('ali', 95))).toEqual({ net: 95, recipientId: BANK, payerName: 'ali' });
  });
  test('مبلغ بفواصل، ومنشن بدون !', () => {
    expect(parseProbotTransfer(`ali, has transferred \`$1,250\` to <@${BANK}>`)).toEqual({ net: 1250, recipientId: BANK, payerName: 'ali' });
  });
  test('بادئة emoji بدون | وبدون ماركداون', () => {
    expect(parseProbotTransfer(`ali_9, has transferred $19 to <@!${BANK}>.`)).toEqual({ net: 19, recipientId: BANK, payerName: 'ali_9' });
  });
  test('رسالة ProBot أخرى (عرض رصيد) لا تُعدّ تحويلاً حتى لو حوت مبلغاً ومنشن الحساب', () => {
    expect(parseProbotTransfer(`ali, your balance is \`$5000\` <@!${BANK}>`)).toBeNull();
    expect(parseProbotTransfer(`<@!${BANK}> balance: $5000`)).toBeNull();
  });
  test('حقن جملة تحويل داخل نص أطول (مثلاً اسم عرض مصطنع) لا يطابق — النمط مربوط بالرسالة كاملة', () => {
    expect(parseProbotTransfer(`${line('x', 95)} your balance is $5`)).toBeNull();
    expect(parseProbotTransfer(`hello everyone\n${line('x', 95)}`)).toBeNull();
  });
  test('مستلم بلا منشن → لا يطابق (المرجع يؤكد أن ProBot يضع المنشن)', () => {
    expect(parseProbotTransfer('ali, has transferred `$50` to **Bank**')).toBeNull();
  });
  test.each([
    'hello world', '', null, undefined,
    `ali, has transferred \`$0\` to <@!${BANK}>`,
    `ali, has transferred \`$99999999999999999999\` to <@!${BANK}>`,
  ])('نص غير صالح يُرفض: %p', (t) => {
    expect(parseProbotTransfer(t)).toBeNull();
  });
});

describe('getProbotBankId / getProbotBotIds', () => {
  test('حساب الاستلام: snowflake فقط', () => {
    expect(getProbotBankId(GUILD, () => BANK)).toBe(BANK);
    expect(getProbotBankId(GUILD, () => ` ${BANK} `)).toBe(BANK);
    expect(getProbotBankId(GUILD, () => 'abc')).toBeNull();
    expect(getProbotBankId(GUILD, () => '')).toBeNull();
    expect(getProbotBankId(GUILD, () => undefined)).toBeNull();
  });
  test('معرّفات ProBot: افتراضي، أو قائمة مفصولة بفاصلة مع إسقاط غير الصالح', () => {
    expect(getProbotBotIds(GUILD, () => undefined)).toEqual([PROBOT]);
    expect(getProbotBotIds(GUILD, () => '555555555555555555, 666666666666666666')).toEqual(['555555555555555555', '666666666666666666']);
    expect(getProbotBotIds(GUILD, () => 'oops,555555555555555555')).toEqual(['555555555555555555']);
    expect(getProbotBotIds(GUILD, () => 'oops')).toEqual([PROBOT]);
  });
});

function makeHarness({ order, config = { PROBOT_BANK_USER_ID: BANK }, strongPayer = null, buyerUsername = 'ali', confirmOk = true } = {}) {
  const payments = [];
  const notifications = [];
  const sent = [];
  const deps = {
    getConfig: (g, k) => config[k],
    getShopOrderForProbotByChannel: jest.fn((chan, guild) => (order && order.channel_id === chan && order.guild_id === guild ? order : undefined)),
    recordShopProbotPayment: jest.fn((guild, orderId, p) => {
      if (payments.some((x) => x.messageId === p.messageId)) return false;
      payments.push({ orderId, ...p }); return true;
    }),
    getShopProbotPaidNet: jest.fn((orderId) => payments.filter((p) => p.orderId === orderId).reduce((a, p) => a + p.net, 0)),
    queueDashboardNotification: jest.fn((...a) => notifications.push(a)),
    resolvePayerId: jest.fn(async () => strongPayer),
    resolveBuyerUsername: jest.fn(async () => buyerUsername),
    confirmAndFulfillOrderById: jest.fn(async () => (confirmOk ? { ok: true } : { ok: false, reason: 'not_pending' })),
  };
  const msg = (over = {}) => ({
    id: String(Math.floor(Math.random() * 1e15) + 1e17),
    guild: { id: GUILD }, channel: { id: CHAN, send: jest.fn(async (p) => { sent.push(p.content); }) },
    author: { id: PROBOT, bot: true },
    content: line(over.name ?? 'ali', over.net ?? 95, over.recipient ?? BANK),
    embeds: [], ...over.raw,
  });
  return { deps, msg, payments, notifications, sent };
}
const pendingOrder = (over = {}) => ({ id: 7, guild_id: GUILD, channel_id: CHAN, buyer_user_id: BUYER, status: 'pending', probot_required_snapshot: 95, ...over });

describe('handleProbotTransferMessage', () => {
  test('الطريق السعيد (أمر prefix بلا metadata): الصافي المعروض يكفي واسم الدافع = username صاحب الطلب → تأكيد مرة واحدة', async () => {
    const h = makeHarness({ order: pendingOrder() });
    const r = await handleProbotTransferMessage(h.msg({ net: 95 }), {}, h.deps);
    expect(r.reason).toBe('confirmed');
    expect(h.deps.confirmAndFulfillOrderById).toHaveBeenCalledTimes(1);
    expect(h.deps.confirmAndFulfillOrderById).toHaveBeenCalledWith({}, GUILD, 7, 'ProBot (تلقائي)');
    expect(h.payments[0].net).toBe(95);
  });

  test('مرسل ليس ProBot المضبوط → يتجاهل بدون أي استعلام DB', async () => {
    const h = makeHarness({ order: pendingOrder() });
    const m = h.msg(); m.author = { id: '999999999999999999', bot: true };
    expect((await handleProbotTransferMessage(m, {}, h.deps)).reason).toBe('not_probot');
    expect(h.deps.getShopOrderForProbotByChannel).not.toHaveBeenCalled();
  });

  test('عضو ينتحل صيغة ProBot (author.bot=false) → مرفوض', async () => {
    const h = makeHarness({ order: pendingOrder() });
    const m = h.msg(); m.author = { id: PROBOT, bot: false };
    expect((await handleProbotTransferMessage(m, {}, h.deps)).handled).toBe(false);
    expect(h.deps.confirmAndFulfillOrderById).not.toHaveBeenCalled();
  });

  test('عدة معرّفات ProBot (مثل PROBOT_IDS بالمرجع): أي واحد مقبول', async () => {
    const second = '555555555555555555';
    const h = makeHarness({ order: pendingOrder(), config: { PROBOT_BANK_USER_ID: BANK, PROBOT_BOT_ID: `${PROBOT}, ${second}` } });
    const m = h.msg(); m.author = { id: second, bot: true };
    expect((await handleProbotTransferMessage(m, {}, h.deps)).reason).toBe('confirmed');
  });

  test('حساب الاستلام غير مضبوط → الميزة معطّلة (لا أثر)', async () => {
    const h = makeHarness({ order: pendingOrder(), config: {} });
    expect((await handleProbotTransferMessage(h.msg(), {}, h.deps)).reason).toBe('gateway_not_configured');
    expect(h.deps.confirmAndFulfillOrderById).not.toHaveBeenCalled();
  });

  test('مستلم مختلف عن حساب السيرفر → مرفوض ولا يُسجَّل', async () => {
    const h = makeHarness({ order: pendingOrder() });
    const r = await handleProbotTransferMessage(h.msg({ recipient: '666666666666666666' }), {}, h.deps);
    expect(r.reason).toBe('wrong_recipient');
    expect(h.payments).toHaveLength(0);
  });

  test('قناة بدون طلب ProBot → يتجاهل', async () => {
    const h = makeHarness({ order: pendingOrder({ channel_id: '777777777777777777' }) });
    expect((await handleProbotTransferMessage(h.msg(), {}, h.deps)).reason).toBe('no_probot_order_in_channel');
  });

  test('عزل السيرفرات: نفس القناة لكن من سيرفر آخر → لا يُطابَق الطلب', async () => {
    const h = makeHarness({ order: pendingOrder() });
    const m = h.msg(); m.guild = { id: '888888888888888888' };
    expect((await handleProbotTransferMessage(m, {}, h.deps)).reason).toBe('no_probot_order_in_channel');
    expect(h.deps.confirmAndFulfillOrderById).not.toHaveBeenCalled();
  });

  describe('هوية الدافع', () => {
    test('اسم الدافع بالرسالة ≠ username صاحب الطلب → لا تأكيد ولا تسجيل، وتنبيه بالقناة', async () => {
      const h = makeHarness({ order: pendingOrder() });
      const r = await handleProbotTransferMessage(h.msg({ name: 'someone_else' }), {}, h.deps);
      expect(r.reason).toBe('payer_unverified');
      expect(h.deps.confirmAndFulfillOrderById).not.toHaveBeenCalled();
      expect(h.payments).toHaveLength(0);
      expect(h.sent).toHaveLength(1);
    });
    test('مطابقة username حرفية: فروق حالة الأحرف/أجزاء اسم لا تكفي (لا substring كما بالمرجع)', async () => {
      for (const name of ['ALI', 'al', 'ali2', 'xali']) {
        const h = makeHarness({ order: pendingOrder() });
        expect((await handleProbotTransferMessage(h.msg({ name }), {}, h.deps)).reason).toBe('payer_unverified');
      }
    });
    test('تعذّر معرفة username صاحب الطلب → fail-closed', async () => {
      const h = makeHarness({ order: pendingOrder(), buyerUsername: null });
      expect((await handleProbotTransferMessage(h.msg(), {}, h.deps)).reason).toBe('payer_unverified');
    });
    test('مصدر قوي (interaction/رد) يطابق صاحب الطلب → يكفي حتى لو الاسم المعروض مختلف', async () => {
      const h = makeHarness({ order: pendingOrder(), strongPayer: BUYER });
      expect((await handleProbotTransferMessage(h.msg({ name: 'Display Name' }), {}, h.deps)).reason).toBe('confirmed');
    });
    test('مصدر قوي يقول شخصاً آخر → مرفوض حتى لو اسم الجملة يطابق صاحب الطلب', async () => {
      const h = makeHarness({ order: pendingOrder(), strongPayer: '999999999999999998' });
      const r = await handleProbotTransferMessage(h.msg({ name: 'ali' }), {}, h.deps);
      expect(r.reason).toBe('payer_unverified');
      expect(h.deps.confirmAndFulfillOrderById).not.toHaveBeenCalled();
    });
  });

  describe('المبالغ (الصافي المعروض)', () => {
    test('دفع ناقص: لا تأكيد، ويُخبَر العميل بالأمر المطلوب بالمتبقي', async () => {
      const h = makeHarness({ order: pendingOrder({ probot_required_snapshot: 95 }) });
      const r = await handleProbotTransferMessage(h.msg({ net: 47 }), {}, h.deps); // أرسل 50
      expect(r.reason).toBe('partial_payment');
      expect(h.deps.confirmAndFulfillOrderById).not.toHaveBeenCalled();
      expect(h.sent[0]).toContain(`#credit ${BANK} ${grossRequiredForNet(48)}`);
    });
    test('دفعتان تكمّلان الطلب', async () => {
      const h = makeHarness({ order: pendingOrder({ probot_required_snapshot: 95 }) });
      await handleProbotTransferMessage(h.msg({ net: 47 }), {}, h.deps);
      const r = await handleProbotTransferMessage(h.msg({ net: 48 }), {}, h.deps);
      expect(r.reason).toBe('confirmed');
      expect(h.deps.confirmAndFulfillOrderById).toHaveBeenCalledTimes(1);
    });
    test('سعر 1 (بلا ضريبة): صافي 1 يكفي', async () => {
      const h = makeHarness({ order: pendingOrder({ probot_required_snapshot: 1 }) });
      expect((await handleProbotTransferMessage(h.msg({ net: 1 }), {}, h.deps)).reason).toBe('confirmed');
    });
    test('دفع زائد: يؤكد وينبّه بالفرق', async () => {
      const h = makeHarness({ order: pendingOrder({ probot_required_snapshot: 50 }) });
      const r = await handleProbotTransferMessage(h.msg({ net: 95 }), {}, h.deps);
      expect(r.reason).toBe('confirmed');
      expect(h.notifications.some((n) => n[1] === 'shop_probot_overpaid')).toBe(true);
    });
  });

  test('replay: نفس رسالة التحويل مرتين تؤكد مرة واحدة فقط', async () => {
    const h = makeHarness({ order: pendingOrder() });
    const m = h.msg({ net: 95 });
    await handleProbotTransferMessage(m, {}, h.deps);
    const again = await handleProbotTransferMessage(m, {}, h.deps);
    expect(again.reason).toBe('duplicate_message');
    expect(h.deps.confirmAndFulfillOrderById).toHaveBeenCalledTimes(1);
  });

  test('دفع متأخر لطلب ملغى: يُسجَّل + تنبيه للطاقم، ولا يؤكد', async () => {
    const h = makeHarness({ order: pendingOrder({ status: 'cancelled' }) });
    const r = await handleProbotTransferMessage(h.msg(), {}, h.deps);
    expect(r.reason).toBe('order_not_pending');
    expect(h.payments).toHaveLength(1);
    expect(h.notifications.some((n) => n[1] === 'shop_probot_orphan')).toBe(true);
    expect(h.deps.confirmAndFulfillOrderById).not.toHaveBeenCalled();
  });

  test('سباق مع الموظف: التأكيد يرجع not_pending → تنبيه orphan (لا فقدان صامت)', async () => {
    const h = makeHarness({ order: pendingOrder(), confirmOk: false });
    const r = await handleProbotTransferMessage(h.msg(), {}, h.deps);
    expect(r.reason).toBe('not_pending');
    expect(h.notifications.some((n) => n[1] === 'shop_probot_orphan')).toBe(true);
  });

  test('رسالة ProBot ليست تحويلاً (عرض رصيد) → تتجاهل', async () => {
    const h = makeHarness({ order: pendingOrder() });
    const m = h.msg(); m.content = `ali, your balance is \`$5000\` <@!${BANK}>`;
    expect((await handleProbotTransferMessage(m, {}, h.deps)).reason).toBe('not_a_transfer');
    expect(h.deps.confirmAndFulfillOrderById).not.toHaveBeenCalled();
  });

  test('الرد على القناة لا يمنشن أحداً (allowedMentions فارغ)', async () => {
    const h = makeHarness({ order: pendingOrder({ probot_required_snapshot: 500 }) });
    const m = h.msg({ net: 10 });
    await handleProbotTransferMessage(m, {}, h.deps);
    expect(m.channel.send).toHaveBeenCalledWith(expect.objectContaining({ allowedMentions: { parse: [] } }));
  });
});
