const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const BOT = 'bot1';
const DAY = 86400000;
const member = (id, position, extra = {}) => ({ id, roles: { highest: { position } }, bannable: true, kickable: true, moderatable: true, ...extra });
const user = (id) => ({ id, tag: `${id}#0`, send: jest.fn(async () => {}) });

function makeGuild(members = [], guildId = 'guildA') {
  const state = { bans: new Map(), createCalls: [], removeCalls: [], kickReasons: [], timeoutReasons: [], failRemove: null };
  const byId = new Map(members.map(m => [m.id, m]));
  members.forEach(m => {
    m.kick = async (r) => state.kickReasons.push(r);
    m.timeout = async (ms, r) => state.timeoutReasons.push(r);
  });
  const guild = {
    id: guildId, name: 'G', ownerId: 'owner1', client: { user: { id: BOT } }, channels: { cache: new Map() },
    members: { fetch: async (id) => { if (!byId.has(id)) throw new Error('Unknown Member'); return byId.get(id); } },
    bans: {
      create: async (id, opts) => { state.createCalls.push({ id, ...opts }); state.bans.set(id, { reason: opts.reason }); },
      remove: async (id, reason) => {
        if (state.failRemove) throw state.failRemove;
        state.removeCalls.push({ id, reason }); state.bans.delete(id);
      },
      fetch: async (arg) => {
        if (arg && typeof arg === 'object') {
          const b = state.bans.get(arg.user);
          if (!b) { const e = new Error('Unknown Ban'); e.code = 10026; throw e; }
          return { user: { id: arg.user }, reason: b.reason };
        }
        return state.bans; // Map: has()/get()
      },
    },
  };
  return { guild, state };
}
const makeClient = (...guilds) => {
  const map = new Map(guilds.map(g => [g.id, g]));
  return { user: { id: BOT }, guilds: { cache: map, fetch: async (id) => { if (!map.has(id)) throw new Error('Unknown Guild'); return map.get(id); } } };
};

describe('حظر مؤقت', () => {
  let db, tmpPath, mod, handler;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    mod = require('../utils/moderation');
    handler = require('../utils/tempBanHandler');
  });
  afterEach(() => cleanupTestDb(tmpPath));
  const rows = () => db.db.prepare('SELECT * FROM temp_bans ORDER BY id').all();
  const markerOf = (row) => new Date(row.expires_at).toISOString();

  describe('banUser مع مدة', () => {
    test('يسجّل صفاً نشطاً ويضع وسم الانتهاء بسبب سجل التدقيق (≤ 512) ويذكر المدة بالحالة', async () => {
      const { guild, state } = makeGuild([member('mod', 10), member('t', 5)]);
      const before = Date.now();
      const res = await mod.banUser(guild, user('t'), user('mod'), 'سبب', 0, 7 * DAY);
      expect(res.ok).toBe(true);
      const [row] = rows();
      expect(row).toMatchObject({ guild_id: 'guildA', user_id: 't', status: 'active', banned_by: 'mod', attempts: 0 });
      expect(row.expires_at).toBeGreaterThanOrEqual(before + 7 * DAY);
      expect(row.expires_at).toBeLessThanOrEqual(Date.now() + 7 * DAY);
      expect(state.createCalls[0].reason).toContain(markerOf(row));
      expect(state.createCalls[0].reason.length).toBeLessThanOrEqual(512);
      expect(db.db.prepare('SELECT reason FROM mod_cases').get().reason).toMatch(/مؤقت/);
    });

    test('بدون مدة: حظر دائم بلا صف (السلوك القديم)', async () => {
      const { guild } = makeGuild([member('mod', 10), member('t', 5)]);
      expect((await mod.banUser(guild, user('t'), user('mod'), 'x')).ok).toBe(true);
      expect(rows()).toHaveLength(0);
    });

    test.each([[1000], [59999], [366 * DAY], [NaN], [-5 * DAY]])('مدة غير صالحة (%p) تُرفض قبل الحظر', async (bad) => {
      const { guild, state } = makeGuild([member('mod', 10), member('t', 5)]);
      const res = await mod.banUser(guild, user('t'), user('mod'), 'x', 0, bad);
      expect(res.ok).toBe(false);
      expect(state.createCalls).toHaveLength(0);
      expect(rows()).toHaveLength(0);
    });

    test('حظر جديد (دائم أو مؤقت) يُحلّ محل المؤقت النشط القديم لنفس العضو', async () => {
      const { guild } = makeGuild([member('mod', 10), member('t', 5)]);
      await mod.banUser(guild, user('t'), user('mod'), 'a', 0, 3 * DAY);
      await mod.banUser(guild, user('t'), user('mod'), 'b'); // دائم
      expect(rows().map(r => r.status)).toEqual(['superseded']);
      await mod.banUser(guild, user('t'), user('mod'), 'c', 0, DAY);
      await mod.banUser(guild, user('t'), user('mod'), 'd', 0, 2 * DAY);
      expect(rows().map(r => r.status)).toEqual(['superseded', 'superseded', 'active']);
    });

    test('الحظر الفاشل (رتبة البوت/هرمية) لا يترك صفاً', async () => {
      const { guild } = makeGuild([member('mod', 5), member('boss', 10)]);
      expect((await mod.banUser(guild, user('boss'), user('mod'), 'x', 0, DAY)).ok).toBe(false);
      expect(rows()).toHaveLength(0);
    });

    test('الرفع اليدوي يُلغي المؤقت النشط (حتى لا يرفع حظراً دائماً لاحقاً)', async () => {
      const { guild } = makeGuild([member('mod', 10), member('t', 5)]);
      await mod.banUser(guild, user('t'), user('mod'), 'a', 0, 3 * DAY);
      expect((await mod.unbanUser(guild, 't', user('mod'), 'عفو')).ok).toBe(true);
      expect(rows().map(r => r.status)).toEqual(['revoked']);
    });

    test('عزل: رفع/حظر بسيرفر B لا يمس مؤقتات A', async () => {
      const a = makeGuild([member('mod', 10), member('t', 5)], 'guildA');
      const b = makeGuild([member('mod', 10), member('t', 5)], 'guildB');
      await mod.banUser(a.guild, user('t'), user('mod'), 'a', 0, 3 * DAY);
      await mod.banUser(b.guild, user('t'), user('mod'), 'b'); // دائم بسيرفر B
      await mod.unbanUser(b.guild, 't', user('mod'), 'x');
      expect(rows().filter(r => r.guild_id === 'guildA').map(r => r.status)).toEqual(['active']);
    });
  });

  describe('وظيفة checkDueTempBans', () => {
    async function tempBanned({ expiresInMs = -1000, guildId = 'guildA' } = {}) {
      const g = makeGuild([member('mod', 10), member('t', 5)], guildId);
      await mod.banUser(g.guild, user('t'), user('mod'), 'سبب', 0, DAY);
      db.db.prepare('UPDATE temp_bans SET expires_at = ? WHERE guild_id = ?').run(Date.now() + expiresInMs, guildId);
      const row = db.db.prepare('SELECT * FROM temp_bans WHERE guild_id = ?').get(guildId);
      g.state.bans.set('t', { reason: `سبب ⏳ tempban until ${new Date(row.expires_at).toISOString()}` });
      return g;
    }

    test('المستحق: يرفع الحظر بحساب البوت ويسجّل حالة unban ويعلّمه expired', async () => {
      const g = await tempBanned();
      await handler.checkDueTempBans(makeClient(g.guild));
      expect(g.state.removeCalls).toHaveLength(1);
      expect(g.state.removeCalls[0].id).toBe('t');
      expect(rows()[0].status).toBe('expired');
      expect(db.db.prepare("SELECT moderator_id FROM mod_cases WHERE action_type = 'unban'").get().moderator_id).toBe(BOT);
    });

    test('غير المستحق: لا يُمس', async () => {
      const g = await tempBanned({ expiresInMs: 3 * DAY });
      await handler.checkDueTempBans(makeClient(g.guild));
      expect(g.state.removeCalls).toHaveLength(0);
      expect(rows()[0].status).toBe('active');
    });

    test('أُعيد حظره بسبب مختلف (دائم/من ديسكورد): superseded ولا يُرفع', async () => {
      const g = await tempBanned();
      g.state.bans.set('t', { reason: 'حظر دائم من مشرف' });
      await handler.checkDueTempBans(makeClient(g.guild));
      expect(g.state.removeCalls).toHaveLength(0);
      expect(rows()[0].status).toBe('superseded');
    });

    test('لم يعد محظوراً (رُفع من ديسكورد): expired بدون استدعاء رفع', async () => {
      const g = await tempBanned();
      g.state.bans.delete('t');
      await handler.checkDueTempBans(makeClient(g.guild));
      expect(g.state.removeCalls).toHaveLength(0);
      expect(rows()[0].status).toBe('expired');
    });

    test('فشل الرفع (صلاحيات/شبكة): يبقى نشطاً ويُعدّ المحاولات، وبعد 10 يصير failed ويُبلَّغ', async () => {
      const g = await tempBanned();
      g.state.failRemove = new Error('Missing Permissions');
      const client = makeClient(g.guild);
      for (let i = 1; i <= 9; i++) {
        await handler.checkDueTempBans(client);
        expect(rows()[0]).toMatchObject({ status: 'active', attempts: i });
      }
      await handler.checkDueTempBans(client);
      expect(rows()[0]).toMatchObject({ status: 'failed', attempts: 10 });
      await handler.checkDueTempBans(client); // لا معالجة بعد failed
      expect(rows()[0].attempts).toBe(10);
    });

    test('بعد زوال الخطأ يُرفع بنجاح بالمحاولة التالية', async () => {
      const g = await tempBanned();
      g.state.failRemove = new Error('timeout');
      const client = makeClient(g.guild);
      await handler.checkDueTempBans(client);
      g.state.failRemove = null;
      await handler.checkDueTempBans(client);
      expect(rows()[0].status).toBe('expired');
      expect(g.state.removeCalls).toHaveLength(1);
    });

    test('السيرفر غير متاح للبوت: failed (لا يُعاد للأبد)', async () => {
      const g = await tempBanned();
      await handler.checkDueTempBans(makeClient()); // العميل لا يعرف السيرفر
      expect(rows()[0].status).toBe('failed');
    });

    test('عزل السيرفرات: يرفع بسيرفره فقط', async () => {
      const a = await tempBanned({ guildId: 'guildA' });
      const b = await tempBanned({ guildId: 'guildB' });
      b.state.bans.set('t', { reason: 'x' });
      db.db.prepare("UPDATE temp_bans SET expires_at = ? WHERE guild_id = 'guildB'").run(Date.now() + DAY); // B غير مستحق
      await handler.checkDueTempBans(makeClient(a.guild, b.guild));
      expect(a.state.removeCalls).toHaveLength(1);
      expect(b.state.removeCalls).toHaveLength(0);
    });

    test('خطأ بصف واحد لا يوقف باقي الصفوف', async () => {
      const a = await tempBanned({ guildId: 'guildA' });
      const b = await tempBanned({ guildId: 'guildB' });
      a.state.failRemove = new Error('boom');
      await handler.checkDueTempBans(makeClient(a.guild, b.guild));
      expect(b.state.removeCalls).toHaveLength(1);
    });
  });

  describe('أمر /ban', () => {
    const loadBan = () => require('../commands/moderation/ban');
    function slash(guild, { reason = 'x', duration = null } = {}) {
      const replies = [];
      const target = { ...user('t'), bot: false, toString: () => '<@t>' };
      return {
        replies,
        interaction: {
          guild, member: { guild, permissions: { has: () => true }, roles: { cache: { some: () => false } } }, user: { id: 'mod', tag: 'mod#0' },
          options: { getUser: () => target, getString: (n) => (n === 'duration' ? duration : reason), getInteger: () => 0 },
          reply: async (m) => { replies.push(m); }, deferReply: async () => {}, editReply: async (m) => { replies.push(m); },
        },
      };
    }
    test('الأمر يعرّف خيار duration اختيارياً', () => {
      const opt = loadBan().data.toJSON().options.find(o => o.name === 'duration');
      expect(opt).toBeDefined();
      expect(opt.required).toBeFalsy();
    });
    test('duration=7d: حظر مؤقت والرد يذكر المدة', async () => {
      const { guild } = makeGuild([member('mod', 10), member('t', 5)]);
      const t = slash(guild, { duration: '7d' });
      await loadBan().execute(t.interaction);
      expect(rows()).toHaveLength(1);
      expect(rows()[0].expires_at - Date.now()).toBeGreaterThan(6.9 * DAY);
      expect(t.replies.at(-1).content).toMatch(/7d|مؤقت/);
    });
    test('duration غير مفهومة: ردّ خطأ مخفي وبدون حظر', async () => {
      const { guild, state } = makeGuild([member('mod', 10), member('t', 5)]);
      const t = slash(guild, { duration: 'غدا' });
      await loadBan().execute(t.interaction);
      expect(state.createCalls).toHaveLength(0);
      expect(t.replies.at(-1).content).toMatch(/مدة/);
    });
    test('بدون duration: حظر دائم', async () => {
      const { guild } = makeGuild([member('mod', 10), member('t', 5)]);
      await loadBan().execute(slash(guild).interaction);
      expect(rows()).toHaveLength(0);
    });
  });

  describe('سبب سجل التدقيق ≤ 512 حرفاً بكل استدعاءات ديسكورد', () => {
    const LONG = 'س'.repeat(1500);
    test('ban/kick/timeout/unban كلها', async () => {
      const g = makeGuild([member('mod', 10), member('a', 5), member('b', 5), member('c', 5)]);
      await mod.banUser(g.guild, user('a'), user('mod'), LONG);
      await mod.kickUser(g.guild, user('b'), user('mod'), LONG);
      await mod.timeoutUser(g.guild, user('c'), user('mod'), '10m', LONG);
      await mod.unbanUser(g.guild, 'a', user('mod'), LONG);
      const all = [g.state.createCalls[0].reason, g.state.kickReasons[0], g.state.timeoutReasons[0], g.state.removeCalls[0].reason];
      for (const r of all) { expect(typeof r).toBe('string'); expect(r.length).toBeLessThanOrEqual(512); }
    });
    test('ban مؤقت بسبب طويل: الوسم يبقى كاملاً داخل 512', async () => {
      const g = makeGuild([member('mod', 10), member('t', 5)]);
      await mod.banUser(g.guild, user('t'), user('mod'), LONG, 0, DAY);
      const [row] = rows();
      const r = g.state.createCalls[0].reason;
      expect(r.length).toBeLessThanOrEqual(512);
      expect(r).toContain(markerOf(row));
    });
  });
});
