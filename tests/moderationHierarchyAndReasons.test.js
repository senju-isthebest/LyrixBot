const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const OWNER = 'owner1', BOT = 'bot1';

function makeGuild(members) {
  const calls = { ban: [], unban: [], kick: [], timeout: [] };
  const byId = new Map(members.map(m => [m.id, m]));
  members.forEach(m => {
    m.kick = async () => calls.kick.push(m.id);
    m.timeout = async (ms) => calls.timeout.push([m.id, ms]);
  });
  const guild = {
    id: 'guildA', name: 'G', ownerId: OWNER,
    client: { user: { id: BOT } },
    channels: { cache: new Map() },
    members: { fetch: async (id) => { if (!byId.has(id)) throw new Error('Unknown Member'); return byId.get(id); } },
    bans: { create: async (id) => calls.ban.push(id), fetch: async () => new Map(), remove: async () => {} },
  };
  return { guild, calls };
}
const member = (id, position, extra = {}) => ({
  id, roles: { highest: { position } }, bannable: true, kickable: true, moderatable: true, ...extra,
});
const user = (id) => ({ id, tag: `${id}#0`, send: jest.fn(async () => {}) });

describe('Moderation — التسلسل الهرمي للمنفّذ', () => {
  let db, tmpPath, mod;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); mod = require('../utils/moderation'); });
  afterEach(() => cleanupTestDb(tmpPath));
  const cases = () => db.db.prepare('SELECT * FROM mod_cases').all();

  test.each(['banUser', 'kickUser', 'timeoutUser'])('%s: مشرف أدنى رتبة لا يقدر على هدف أعلى منه ولا تُسجَّل حالة', async (fn) => {
    const { guild, calls } = makeGuild([member('mod', 5), member('target', 10)]);
    const args = fn === 'timeoutUser' ? [guild, user('target'), user('mod'), '10m', 'r'] : [guild, user('target'), user('mod'), 'r'];
    const res = await mod[fn](...args);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/رتبت/);
    expect(calls.ban.concat(calls.kick, calls.timeout)).toHaveLength(0);
    expect(cases()).toHaveLength(0);
  });

  test('رتبة مساوية تُرفض أيضاً (لا مشرف يعاقب نظيره)', async () => {
    const { guild, calls } = makeGuild([member('mod', 7), member('peer', 7)]);
    expect((await mod.banUser(guild, user('peer'), user('mod'), 'r')).ok).toBe(false);
    expect(calls.ban).toHaveLength(0);
  });

  test('رتبة أعلى تنجح وتُسجَّل الحالة', async () => {
    const { guild, calls } = makeGuild([member('mod', 10), member('target', 5)]);
    const res = await mod.banUser(guild, user('target'), user('mod'), 'r');
    expect(res.ok).toBe(true);
    expect(calls.ban).toEqual(['target']);
    expect(cases()).toHaveLength(1);
  });

  test('untimeoutUser يخضع للتسلسل أيضاً', async () => {
    const { guild, calls } = makeGuild([member('mod', 5), member('target', 10)]);
    expect((await mod.untimeoutUser(guild, user('target'), user('mod'), 'r')).ok).toBe(false);
    expect(calls.timeout).toHaveLength(0);
  });

  test('مالك السيرفر يتجاوز التسلسل؛ ولا أحد يقدر على المالك', async () => {
    const { guild, calls } = makeGuild([member(OWNER, 1), member('target', 50), member('mod', 99)]);
    expect((await mod.kickUser(guild, user('target'), user(OWNER), 'r')).ok).toBe(true);
    expect(calls.kick).toEqual(['target']);
    const r = await mod.kickUser(guild, user(OWNER), user('mod'), 'r'); // الهدف = المالك
    expect(r.ok).toBe(false);
    expect(calls.kick).toEqual(['target']);
  });

  test('إجراء آلي من البوت (automod) لا يخضع لهرمية المنفّذ', async () => {
    const { guild, calls } = makeGuild([member(BOT, 1), member('target', 50)]);
    const res = await mod.timeoutUser(guild, user('target'), user(BOT), '10m', 'automod');
    expect(res.ok).toBe(true);
    expect(calls.timeout).toHaveLength(1);
  });

  test('منفّذ لا يمكن التحقق من عضويته = رفض (fail closed)', async () => {
    const { guild, calls } = makeGuild([member('target', 5)]); // المنفّذ غير موجود
    expect((await mod.banUser(guild, user('target'), user('ghost'), 'r')).ok).toBe(false);
    expect(calls.ban).toHaveLength(0);
  });

  test('حظر بمعرّف لحساب ليس عضواً: لا هرمية تنطبق (السلوك القديم محفوظ)', async () => {
    const { guild, calls } = makeGuild([member('mod', 5)]);
    const res = await mod.banUser(guild, user('outsider'), user('mod'), 'r');
    expect(res.ok).toBe(true);
    expect(calls.ban).toEqual(['outsider']);
  });
});

describe('Moderation — أسباب طويلة', () => {
  let db, tmpPath, mod;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); mod = require('../utils/moderation'); });
  afterEach(() => cleanupTestDb(tmpPath));
  const LONG = 'س'.repeat(1500), HUGE = 'س'.repeat(6000);

  test('warn بسبب 1500 حرف: ينجح، DM يُرسل، والسبب المحفوظ مقصوص', async () => {
    const { guild } = makeGuild([member('mod', 10)]);
    const target = user('target');
    const res = await mod.warnUser(guild, target, user('mod'), LONG);
    expect(res.ok).toBe(true);
    expect(target.send).toHaveBeenCalledTimes(1);
    const row = db.db.prepare('SELECT reason FROM warnings WHERE id = ?').get(res.warnId);
    expect(row.reason.length).toBeLessThanOrEqual(900);
  });

  test('ban بسبب 6000 حرف (أقصى ما يسمح به Discord): ينفَّذ الحظر ويُسجَّل بلا استثناء', async () => {
    const { guild, calls } = makeGuild([member('mod', 10), member('target', 5)]);
    const res = await mod.banUser(guild, user('target'), user('mod'), HUGE);
    expect(res.ok).toBe(true);
    expect(calls.ban).toEqual(['target']);
    expect(db.db.prepare('SELECT reason FROM mod_cases').get().reason.length).toBeLessThanOrEqual(900);
  });

  test.each(['kickUser', 'timeoutUser'])('%s بسبب طويل ينجح', async (fn) => {
    const { guild } = makeGuild([member('mod', 10), member('target', 5)]);
    const args = fn === 'timeoutUser' ? [guild, user('target'), user('mod'), '10m', LONG] : [guild, user('target'), user('mod'), LONG];
    expect((await mod[fn](...args)).ok).toBe(true);
  });

  test('سبب فارغ/مسافات يرجع للقيمة الافتراضية', async () => {
    const { guild } = makeGuild([member('mod', 10)]);
    const res = await mod.warnUser(guild, user('t'), user('mod'), '   ');
    expect(db.db.prepare('SELECT reason FROM warnings WHERE id = ?').get(res.warnId).reason).toBe('غير محدد');
  });
});
