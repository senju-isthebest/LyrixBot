const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

function chainable() {
  const proxy = new Proxy(function () {}, { get: (t, p) => (p === 'then' ? undefined : () => proxy) });
  return proxy;
}
const discordStub = () => new Proxy({}, { get: () => function Builder() { return chainable(); } });

describe('/giveaway end و reroll — لا يمكن التأثير على مسابقة سيرفر آخر (الثغرة المباشرة)', () => {
  let db, tmpPath, giveawayCmd;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    jest.doMock('discord.js', discordStub);
    jest.doMock('../utils/guildBranding', () => ({ applyGuildBranding: () => {} }));
    jest.doMock('../utils/giveawayHandler', () => ({
      buildGiveawayButton: () => ({}), buildGiveawayEmbed: () => ({}),
      endGiveaway: jest.fn(async () => {}),
    }));
    giveawayCmd = require('../commands/giveaway');
  });
  afterEach(() => cleanupTestDb(tmpPath));

  function makeInteraction(guildId, sub, opts = {}) {
    return {
      guildId, guild: { id: guildId },
      member: { permissions: { has: () => true }, roles: { cache: { some: () => false } } },
      options: { getSubcommand: () => sub, getInteger: (k) => opts[k] },
      reply: jest.fn(async () => {}), editReply: jest.fn(async () => {}),
      deferReply: jest.fn(async () => {}),
      channel: { send: jest.fn(async () => ({ id: 'm1' })) },
      client: {},
    };
  }

  test('end: مسابقة سيرفر آخر → "غير موجودة"، لا تُستدعى endGiveaway، الحالة تبقى active', async () => {
    const { endGiveaway } = require('../utils/giveawayHandler');
    const id = db.createGiveaway('guild-A', 'c1', 'prize', 1, 'host1', Date.now() + 100000);
    const i = makeInteraction('guild-B', 'end', { id });
    await giveawayCmd.execute(i);
    expect(endGiveaway).not.toHaveBeenCalled();
    expect(i.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('ما لقيت مسابقة') }));
    expect(db.getGiveaway(id).status).toBe('active');
  });

  test('reroll: نفس الحماية لمسابقة منتهية بسيرفر آخر', async () => {
    const { endGiveaway } = require('../utils/giveawayHandler');
    const id = db.createGiveaway('guild-A', 'c1', 'prize', 1, 'host1', Date.now() - 1000);
    db.closeGiveaway ? db.closeGiveaway(id) : null;
    const i = makeInteraction('guild-B', 'reroll', { id });
    await giveawayCmd.execute(i);
    expect(endGiveaway).not.toHaveBeenCalled();
  });

  test('الاستخدام الشرعي محفوظ: end لمسابقة نفس السيرفر يعمل كالسابق', async () => {
    const { endGiveaway } = require('../utils/giveawayHandler');
    const id = db.createGiveaway('guild-A', 'c1', 'prize', 1, 'host1', Date.now() + 100000);
    const i = makeInteraction('guild-A', 'end', { id });
    await giveawayCmd.execute(i);
    expect(endGiveaway).toHaveBeenCalledTimes(1);
    expect(i.editReply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining(`#${id}`) }));
  });

  test('رقم مسابقة غير موجود أصلاً: نفس رسالة "غير موجودة" (لا فرق ملاحظ عن سيرفر آخر)', async () => {
    const i = makeInteraction('guild-A', 'end', { id: 999999 });
    await giveawayCmd.execute(i);
    expect(i.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('ما لقيت مسابقة') }));
  });
});

describe('دفاع بعمق: عزل السيرفرات بالأزرار (لا مسار استغلال معروف اليوم، لكن مُختبَر احتياطاً)', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); jest.doMock('discord.js', discordStub); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('giveaway_enter_: زر لسيرفر آخر → "ما عادت متاحة"، لا يُسجَّل دخول', async () => {
    jest.doMock('../utils/guildBranding', () => ({ applyGuildBranding: () => {} }));
    jest.dontMock('../utils/giveawayHandler');
    const { handleGiveawayEntry } = require('../utils/giveawayHandler');
    const id = db.createGiveaway('guild-A', 'c1', 'prize', 1, 'host1', Date.now() + 100000);
    const i = { customId: `giveaway_enter_${id}`, guild: { id: 'guild-B' }, user: { id: 'u1' }, reply: jest.fn(async () => {}) };
    await handleGiveawayEntry(i);
    expect(db.getGiveawayEntryCount(id)).toBe(0);
  });

  test('poll_vote_: تصويت من سيرفر آخر مرفوض ولا يُسجَّل', async () => {
    jest.doMock('../utils/guildBranding', () => ({ applyGuildBranding: () => {} }));
    const { handlePollVote } = require('../utils/pollHandler');
    const id = db.createPoll('guild-A', 'c1', 'q?', ['a', 'b'], 'host1', null);
    const i = { customId: `poll_vote_${id}_0`, guild: { id: 'guild-B' }, user: { id: 'u1' }, update: jest.fn(async () => {}), reply: jest.fn(async () => {}) };
    await handlePollVote(i);
    expect(db.getPollResults(id, 2)).toEqual([0, 0]);
  });

  test('ticket_claim_/ticket_call_/ticket_close_: تذكرة سيرفر آخر → "غير موجودة"، لا حالة تتغيّر', async () => {
    jest.doMock('../utils/guildBranding', () => ({ applyGuildBranding: () => {} }));
    const { handleTicketInteraction: handleTicketButton } = require('../utils/ticketHandler');
    const ticketId = db.createTicket('guild-A', 'c1', 'owner1', 'help');
    for (const prefix of ['ticket_claim_', 'ticket_call_', 'ticket_close_']) {
      const i = {
        customId: `${prefix}${ticketId}`, guild: { id: 'guild-B' }, user: { id: 'staff1' },
        member: { roles: { cache: { some: () => true } }, permissions: { has: () => true } },
        reply: jest.fn(async () => {}), channel: {}, isStringSelectMenu: () => false, isButton: () => true,
      };
      await handleTicketButton(i);
      expect(i.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('غير موجودة') }));
    }
    expect(db.getTicketById(ticketId).status).toBe('open');
    expect(db.getTicketById(ticketId).claimed_by).toBeFalsy();
  });

  test('قرار ترقية: طلب سيرفر آخر → مرفوض، لا تغيير على حالة الطلب', async () => {
    jest.doMock('discord.js', discordStub);
    const { setConfig } = require('../utils/configResolver');
    const { handlePromoteButton } = require('../utils/promotionSystem');
    const id = db.createPromotionRequest('u1', 'guild-A', 'member', 'staff', 100);
    setConfig('guild-B', 'PROMOTION_APPROVER_ROLE_IDS', ['approverRole1']);
    const i = {
      customId: `promote_approve:${id}`, guild: { id: 'guild-B' },
      member: { roles: { cache: { has: () => true } } },
      reply: jest.fn(async () => {}),
    };
    await handlePromoteButton(i, {});
    expect(i.reply).toHaveBeenCalledTimes(1);
    const replyArg = i.reply.mock.calls[0][0];
    expect(replyArg.ephemeral).toBe(true);
    expect(Array.isArray(replyArg.embeds)).toBe(true);
    expect(replyArg.embeds.length).toBeGreaterThan(0);
    const req = db.getPromotionRequest(id);
    expect(req.status ?? 'pending').not.toBe('approved');
  });
});
