const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const BOT = 'bot1', DAY = 86400000, TARGET = '333333333333333333';
const member = (id, position) => ({ id, roles: { highest: { position } }, bannable: true, kickable: true, moderatable: true });

function world(modPosition = 10) {
  const bans = [];
  const members = new Map([['mod', member('mod', modPosition)], [TARGET, member(TARGET, 5)]]);
  const guild = {
    id: 'guildA', name: 'G', ownerId: 'owner1', client: { user: { id: BOT } }, channels: { cache: new Map() },
    members: { fetch: async (id) => { if (!members.has(id)) throw new Error('Unknown'); return members.get(id); } },
    bans: { create: async (id, o) => bans.push({ id, ...o }), fetch: async () => new Map(), remove: async () => {} },
  };
  const replies = [];
  const message = (content) => ({
    guild, content, author: { id: 'mod', bot: false }, member: { guild, permissions: { has: () => true }, roles: { cache: { some: () => false } } },
    channel: { id: 'c1' },
    client: { users: { fetch: async (id) => ({ id, tag: `${id}#0`, bot: false, send: jest.fn(async () => {}) }) } },
    reply: async (m) => { replies.push(m.content); }, delete: async () => {},
  });
  return { bans, replies, message };
}

describe('!tempban', () => {
  let db, tmpPath, handle;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); ({ maybeHandleTextCommand: handle } = require('../utils/textCommandHandler')); });
  afterEach(() => cleanupTestDb(tmpPath));
  const tb = () => db.db.prepare('SELECT * FROM temp_bans').all();

  test('مسجّل كأمر نصي ومحجوز ككلمة لأوامر مخصّصة', () => {
    expect(require('../utils/textCommandHandler').TEXT_COMMAND_NAMES).toContain('tempban');
  });
  test('!tempban @id 7d سبب: حظر مؤقت، صف نشط، ورد يذكر الانتهاء', async () => {
    const w = world();
    expect(await handle(w.message(`!tempban ${TARGET} 7d سبب مخالفة`))).toBe(true);
    expect(w.bans).toHaveLength(1);
    expect(w.bans[0].reason).toMatch(/tempban until/);
    expect(tb()).toHaveLength(1);
    expect(tb()[0].expires_at - Date.now()).toBeGreaterThan(6.9 * DAY);
    expect(w.replies[0]).toMatch(/Case #\d+.*مؤقتاً/s);
    expect(w.replies[0]).toContain('سبب مخالفة');
  });
  test.each([['!tempban'], [`!tempban ${TARGET}`], [`!tempban ${TARGET} غدا`], [`!tempban ${TARGET} 400d`], [`!tempban ${TARGET} 10s`]])('%s → رسالة استخدام/خطأ بلا حظر', async (cmd) => {
    const w = world();
    await handle(w.message(cmd));
    expect(w.bans).toHaveLength(0);
    expect(tb()).toHaveLength(0);
    expect(w.replies[0]).toMatch(/استخدم|مدة/);
  });
  test('الهرمية تنطبق: مشرف أدنى رتبة لا يحظر مؤقتاً أعلى منه', async () => {
    const w = world(1);
    await handle(w.message(`!tempban ${TARGET} 1d x`));
    expect(w.bans).toHaveLength(0);
    expect(w.replies[0]).toMatch(/رتبت/);
  });
  test('بدون صلاحية حظر: رفض', async () => {
    const w = world();
    const m = w.message(`!tempban ${TARGET} 1d x`);
    m.member = { guild: m.guild, permissions: { has: () => false }, roles: { cache: { some: () => false } } };
    await handle(m);
    expect(w.bans).toHaveLength(0);
    expect(w.replies[0]).toMatch(/صلاحية/);
  });
  test('!ban العادي يبقى دائماً بلا صف', async () => {
    const w = world();
    await handle(w.message(`!ban ${TARGET} سبب`));
    expect(w.bans).toHaveLength(1);
    expect(tb()).toHaveLength(0);
  });
});
