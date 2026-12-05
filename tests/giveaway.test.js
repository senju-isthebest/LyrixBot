const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const ROLE = '555555555555555555';
const mkClient = () => {
  const channel = { messages: { fetch: jest.fn(async () => null) }, send: jest.fn(async () => {}) };
  return { channel, client: { channels: { fetch: jest.fn(async () => channel) }, guilds: { cache: new Map() }, users: { fetch: jest.fn(async () => null) } } };
};
const mkInteraction = (gw, userId, { roles = [], guildId = 'gA' } = {}) => ({
  customId: `giveaway_enter_${gw}`, guild: { id: guildId }, user: { id: userId },
  member: { id: userId, roles: { cache: { has: (r) => roles.includes(r) } } },
  channel: { messages: { fetch: jest.fn(async () => null) } }, reply: jest.fn(async () => {}),
});

describe('giveaways', () => {
  let db, tmpPath, H;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); H = require('../utils/giveawayHandler'); });
  afterEach(() => cleanupTestDb(tmpPath));
  const mk = (opts, guild = 'gA', winners = 1) => { const id = db.createGiveaway(guild, 'c1', 'Prize', winners, 'host', Date.now() + 60000, opts); return { id, gw: () => db.getGiveaway(id) }; };

  describe('شروط الدخول', () => {
    test('بلا شروط: يدخل أي أحد (سلوك قديم محفوظ)', async () => {
      const { id } = mk();
      const i = mkInteraction(id, 'u1'); await H.handleGiveawayEntry(i);
      expect(db.getGiveawayEntryCount(id)).toBe(1);
    });
    test('رتبة مطلوبة: بدونها يُرفض ولا يُسجَّل؛ بها يدخل', async () => {
      const { id } = mk({ reqRoleId: ROLE });
      const no = mkInteraction(id, 'u1'); await H.handleGiveawayEntry(no);
      expect(no.reply.mock.calls[0][0].content).toContain(ROLE);
      expect(db.getGiveawayEntryCount(id)).toBe(0);
      await H.handleGiveawayEntry(mkInteraction(id, 'u2', { roles: [ROLE] }));
      expect(db.getGiveawayEntryCount(id)).toBe(1);
    });
    test('حد أدنى للنقاط: أقل يُرفض، يساويه يدخل', async () => {
      const { id } = mk({ minPoints: 50 });
      db.setPoints?.('u1', 'gA', 49); db.setPoints?.('u2', 'gA', 50);
      await H.handleGiveawayEntry(mkInteraction(id, 'u1'));
      await H.handleGiveawayEntry(mkInteraction(id, 'u2'));
      expect(db.getGiveawayEntrants(id)).toEqual(['u2']);
    });
    test('النقاط تُقرأ من سيرفر المسابقة لا من سيرفر آخر', async () => {
      const { id } = mk({ minPoints: 50 }, 'gA');
      db.setPoints?.('u1', 'gB', 9999);
      await H.handleGiveawayEntry(mkInteraction(id, 'u1'));
      expect(db.getGiveawayEntryCount(id)).toBe(0);
    });
    test('زر مسابقة سيرفر آخر لا يدخل أحداً', async () => {
      const { id } = mk({}, 'gB');
      await H.handleGiveawayEntry(mkInteraction(id, 'u1', { guildId: 'gA' }));
      expect(db.getGiveawayEntryCount(id)).toBe(0);
    });
  });

  describe('سجل السحوبات وإعادة السحب', () => {
    const fill = (id, users) => users.forEach(u => db.enterGiveaway(id, u));
    test('السحب الأصلي يُسجَّل بجولة 0، وإعادة السحب بجولة 1 باسم من أعادها', async () => {
      const { id, gw } = mk({}, 'gA', 1); fill(id, ['a', 'b', 'c']);
      const { client } = mkClient();
      const w0 = await H.endGiveaway(client, gw());
      const w1 = await H.endGiveaway(client, gw(), true, 'modX');
      const draws = db.getGiveawayDraws(id, 'gA');
      expect(draws.map(d => [d.round, d.drawn_by])).toEqual([[0, null], [1, 'modX']]);
      expect(draws[0].winners).toEqual(w0); expect(draws[1].winners).toEqual(w1);
    });
    test('إعادة السحب لا تعيد فائزاً سابقاً ما دام هناك مشاركون جدد', async () => {
      const { id, gw } = mk({}, 'gA', 1); fill(id, ['a', 'b', 'c']);
      const { client } = mkClient();
      const seen = new Set((await H.endGiveaway(client, gw())));
      for (let k = 0; k < 2; k++) { const w = await H.endGiveaway(client, gw(), true, 'm'); expect(w).toHaveLength(1); expect(seen.has(w[0])).toBe(false); seen.add(w[0]); }
      expect(seen.size).toBe(3);
      expect(await H.endGiveaway(client, gw(), true, 'm')).toEqual([]); // نفد الجميع
    });
    test('مسابقة قديمة بلا سجل: أول إعادة سحب تُرقَّم 1', async () => {
      const { id, gw } = mk({}, 'gA', 1); fill(id, ['a', 'b']);
      db.db.prepare("UPDATE giveaways SET status='ended' WHERE id=?").run(id);
      await H.endGiveaway(mkClient().client, gw(), true, 'm');
      expect(db.getGiveawayDraws(id, 'gA').map(d => d.round)).toEqual([1]);
    });
    test('إنهاء مزدوج للمسابقة: سحب واحد وإعلان واحد', async () => {
      const { id, gw } = mk({}, 'gA', 1); fill(id, ['a', 'b']);
      const { client, channel } = mkClient();
      await Promise.all([H.endGiveaway(client, gw()), H.endGiveaway(client, gw())]);
      expect(db.getGiveawayDraws(id, 'gA')).toHaveLength(1);
      expect(channel.send).toHaveBeenCalledTimes(1);
    });
    test('السجل مقيّد بالسيرفر', async () => {
      const { id, gw } = mk({}, 'gA', 1); fill(id, ['a']);
      await H.endGiveaway(mkClient().client, gw());
      expect(db.getGiveawayDraws(id, 'gB')).toEqual([]);
    });
    test('الترحيل لا يمس مسابقات موجودة (أعمدة الشروط NULL)', () => {
      const { id, gw } = mk();
      expect(gw().req_role_id).toBeNull(); expect(gw().min_points).toBeNull();
      expect(H.checkGiveawayRequirements(gw(), { id: 'x', roles: { cache: { has: () => false } } })).toBeNull();
    });
  });
});
