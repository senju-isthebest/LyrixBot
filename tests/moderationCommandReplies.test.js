const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const BOT = 'bot1';
const TARGET = '333333333333333333';
const member = (id, position, extra = {}) => ({ id, roles: { highest: { position } }, bannable: true, kickable: true, moderatable: true, ...extra });

function makeGuild(members) {
  const calls = { ban: [], kick: [], timeout: [] };
  const byId = new Map(members.map(m => [m.id, m]));
  members.forEach(m => { m.kick = async () => calls.kick.push(m.id); m.timeout = async (ms) => calls.timeout.push([m.id, ms]); });
  return {
    calls,
    guild: {
      id: 'guildA', name: 'G', ownerId: 'owner1', client: { user: { id: BOT } },
      channels: { cache: new Map() },
      members: { fetch: async (id) => { if (!byId.has(id)) throw new Error('Unknown'); return byId.get(id); } },
      bans: { create: async (id) => calls.ban.push(id), fetch: async () => new Map(), remove: async () => {} },
    },
  };
}
const adminMember = (guild) => ({ guild, permissions: { has: () => true }, roles: { cache: { some: () => false } } });
const targetUser = () => ({ id: TARGET, tag: 'target#0', bot: false, send: jest.fn(async () => {}), displayAvatarURL: () => null, toString: () => `<@${TARGET}>` });

function slash(guild, { sub = null, reason, target = targetUser(), moderatorId = 'mod' }) {
  const out = { replies: [] };
  const push = (m) => { out.replies.push(m); };
  out.interaction = {
    guild, member: adminMember(guild), user: { id: moderatorId, tag: 'mod#0' },
    options: {
      getUser: () => target, getString: (n) => (n === 'reason' ? reason : null), getInteger: () => 0, getSubcommand: () => sub,
    },
    reply: async (m) => push(m), deferReply: async () => {}, editReply: async (m) => push(m),
  };
  return out;
}

describe('أوامر السلاش', () => {
  let db, tmpPath, cfg;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); cfg = require('../utils/configResolver'); });
  afterEach(() => cleanupTestDb(tmpPath));
  const HUGE = 'س'.repeat(6000);

  test('/warn بسبب 6000 حرف: الرد ≤ 2000 حرف ويعرض السبب المقصوص', async () => {
    const { guild } = makeGuild([member('mod', 10), member(TARGET, 5)]);
    const t = slash(guild, { reason: HUGE });
    await require('../commands/moderation/warn').execute(t.interaction);
    expect(t.replies).toHaveLength(1);
    expect(t.replies[0].content.length).toBeLessThanOrEqual(2000);
    expect(t.replies[0].content).toContain('…');
  });

  test('/ban و/kick و/timeout بسبب 6000 حرف: الردود ≤ 2000', async () => {
    for (const [name, extra] of [['ban', {}], ['kick', {}], ['timeout', {}]]) {
      const { guild } = makeGuild([member('mod', 10), member(TARGET, 5)]);
      const t = slash(guild, { reason: HUGE });
      if (name === 'timeout') t.interaction.options.getString = (n) => (n === 'duration' ? '10m' : HUGE);
      await require(`../commands/moderation/${name}`).execute(t.interaction);
      expect(t.replies.length).toBeGreaterThan(0);
      expect(t.replies.at(-1).content.length).toBeLessThanOrEqual(2000);
    }
  });

  test('/warn يذكر التصعيد التلقائي برقم الحالة', async () => {
    cfg.setConfig('guildA', 'MODERATION_WARN_BAN_AT', 1);
    const { guild, calls } = makeGuild([member('mod', 10), member(TARGET, 5)]);
    const t = slash(guild, { reason: 'x' });
    await require('../commands/moderation/warn').execute(t.interaction);
    expect(calls.ban).toEqual([TARGET]);
    expect(t.replies[0].content).toMatch(/تصعيد تلقائي.*حظر.*Case #\d+/s);
  });

  test('/warn يذكر فشل التصعيد بدل الصمت', async () => {
    cfg.setConfig('guildA', 'MODERATION_WARN_KICK_AT', 1);
    const { guild } = makeGuild([member('mod', 10), member(TARGET, 5, { kickable: false })]);
    const t = slash(guild, { reason: 'x' });
    await require('../commands/moderation/warn').execute(t.interaction);
    expect(t.replies[0].content).toMatch(/تعذّر التصعيد التلقائي/);
  });

  test('/warn لعضو أعلى رتبة: ردّ خطأ مخفي ولا تحذير', async () => {
    const { guild } = makeGuild([member('mod', 5), member(TARGET, 10)]);
    const t = slash(guild, { reason: 'x' });
    await require('../commands/moderation/warn').execute(t.interaction);
    expect(t.replies[0].ephemeral).toBe(true);
    expect(t.replies[0].content).toMatch(/رتبت/);
    expect(db.db.prepare('SELECT COUNT(*) c FROM warnings').get().c).toBe(0);
  });

  test('/warnings list مع 30 تحذيراً طويلاً قديماً: الوصف ≤ 4096 مع سطر "و N آخر"', async () => {
    const ins = db.db.prepare("INSERT INTO warnings (guild_id, user_id, moderator_id, reason) VALUES ('guildA', ?, 'mod', ?)");
    for (let i = 0; i < 30; i++) ins.run(TARGET, 'ص'.repeat(900)); // أسباب أطول من أي حد حالي (بيانات قديمة)
    const { guild } = makeGuild([member('mod', 10)]);
    const t = slash(guild, { sub: 'list' });
    await require('../commands/moderation/warnings').execute(t.interaction);
    const desc = t.replies[0].embeds[0].data.description;
    expect(desc.length).toBeLessThanOrEqual(4096);
    expect(desc).toMatch(/تحذير آخر/);
  });
});

describe('الأوامر النصية', () => {
  let db, tmpPath, cfg, maybeHandleTextCommand;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    cfg = require('../utils/configResolver');
    ({ maybeHandleTextCommand } = require('../utils/textCommandHandler'));
  });
  afterEach(() => cleanupTestDb(tmpPath));

  function textMessage(guild, content, authorId = 'mod') {
    const replies = [];
    return {
      replies,
      message: {
        guild, content, author: { id: authorId, bot: false }, member: adminMember(guild), channel: { id: 'c1' },
        client: { users: { fetch: async (id) => ({ ...targetUser(), id }) } },
        reply: async (m) => { replies.push(m.content); },
        delete: async () => {},
      },
    };
  }

  test('!warn بسبب طويل: الرد ≤ 2000 مع وصف التصعيد', async () => {
    cfg.setConfig('guildA', 'MODERATION_WARN_TIMEOUT_AT', 1);
    const { guild, calls } = makeGuild([member('mod', 10), member(TARGET, 5)]);
    const t = textMessage(guild, `!warn ${TARGET} ${'ع'.repeat(6000)}`);
    expect(await maybeHandleTextCommand(t.message)).toBe(true);
    expect(calls.timeout).toHaveLength(1);
    expect(t.replies[0].length).toBeLessThanOrEqual(2000);
    expect(t.replies[0]).toMatch(/تصعيد تلقائي.*تايم آوت/s);
  });

  test('!warn لعضو أعلى: رسالة الرفض بدل Case', async () => {
    const { guild } = makeGuild([member('mod', 5), member(TARGET, 10)]);
    const t = textMessage(guild, `!warn ${TARGET} x`);
    await maybeHandleTextCommand(t.message);
    expect(t.replies[0]).toMatch(/رتبت/);
    expect(t.replies[0]).not.toMatch(/Case #/);
  });

  test('!warnings مع 30 تحذيراً: الرد ≤ 2000', async () => {
    const ins = db.db.prepare("INSERT INTO warnings (guild_id, user_id, moderator_id, reason) VALUES ('guildA', ?, 'mod', ?)");
    for (let i = 0; i < 30; i++) ins.run(TARGET, 'ص'.repeat(900));
    const { guild } = makeGuild([member('mod', 10)]);
    const t = textMessage(guild, `!warnings ${TARGET}`);
    await maybeHandleTextCommand(t.message);
    expect(t.replies[0].length).toBeLessThanOrEqual(2000);
    expect(t.replies[0]).toMatch(/تحذير آخر/);
  });
});
