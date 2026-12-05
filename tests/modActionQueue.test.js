const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const BOT = 'bot1';
const DAY = 86400000;

function makeWorld(guildIds = ['guildA']) {
  const calls = { ban: [], kick: [], timeout: [], untimeout: [], remove: [] };
  const users = new Map();
  const worldGuilds = new Map();
  const addUser = (id, extra = {}) => { const u = { id, tag: `${id}#0`, bot: false, send: jest.fn(async () => {}), ...extra }; users.set(id, u); return u; };
  const makeMember = (guildId, id, { position = 5, admin = false, roleIds = [] } = {}) => {
    const user = users.get(id) || addUser(id);
    const m = {
      id, user, guild: { id: guildId }, bannable: true, kickable: true, moderatable: true,
      permissions: { has: () => admin },
      roles: { highest: { position }, cache: { some: (fn) => roleIds.some(rid => fn({ id: rid })) } },
      kick: async () => calls.kick.push({ guildId, id }),
      timeout: async (ms) => { (ms === null ? calls.untimeout : calls.timeout).push({ guildId, id, ms }); },
    };
    worldGuilds.get(guildId).memberMap.set(id, m);
    return m;
  };
  for (const gid of guildIds) {
    const memberMap = new Map(); const banMap = new Map();
    worldGuilds.set(gid, {
      id: gid, name: `G ${gid}`, ownerId: 'owner1', memberMap, banMap, client: { user: { id: BOT } }, channels: { cache: new Map() },
      members: { fetch: async (id) => { if (!memberMap.has(id)) throw new Error('Unknown Member'); return memberMap.get(id); } },
      bans: {
        create: async (id, opts) => { if (worldGuilds.get(gid).failBan) throw new Error('boom'); calls.ban.push({ guildId: gid, id, ...opts }); banMap.set(id, { reason: opts.reason }); },
        remove: async (id) => { calls.remove.push({ guildId: gid, id }); banMap.delete(id); },
        fetch: async (arg) => { if (arg && typeof arg === 'object') { const b = banMap.get(arg.user); if (!b) { const e = new Error('Unknown Ban'); e.code = 10026; throw e; } return b; } return banMap; },
      },
    });
  }
  const client = {
    user: { id: BOT }, guilds: { cache: worldGuilds, fetch: async (id) => { if (!worldGuilds.has(id)) throw new Error('Unknown Guild'); return worldGuilds.get(id); } },
    users: { fetch: async (id) => { if (!users.has(id)) throw new Error('Unknown User'); return users.get(id); } },
  };
  return { client, calls, addUser, makeMember, guild: (id) => worldGuilds.get(id) };
}

describe('تنفيذ طلبات الإشراف من اللوحة', () => {
  let db, tmpPath, queue, cfg, w;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    queue = require('../utils/modActionQueue');
    cfg = require('../utils/configResolver');
    w = makeWorld(['guildA', 'guildB']);
    w.addUser('target', {}); w.addUser('boss');
    w.makeMember('guildA', 'mod', { position: 10, admin: true });
    w.makeMember('guildA', 'target', { position: 5 });
    w.makeMember('guildA', 'boss', { position: 20 });
  });
  afterEach(() => cleanupTestDb(tmpPath));

  const req = (o = {}) => db.createModActionRequest({ guildId: 'guildA', actorId: 'mod', action: 'warn', targetUserId: 'target', reason: 'سبب', ...o }).id;
  const row = (id) => db.db.prepare('SELECT * FROM mod_action_requests WHERE id = ?').get(id);
  const run = () => queue.processModActionQueue(w.client);

  describe('الصلاحيات', () => {
    test('منفّذ غير مشرف (لا أدمن ولا رتبة إشراف): denied بلا أي إجراء', async () => {
      w.makeMember('guildA', 'plain', { position: 30 });
      const id = req({ actorId: 'plain', action: 'kick' });
      await run();
      expect(row(id).status).toBe('denied');
      expect(w.calls.kick).toHaveLength(0);
    });
    test('منفّذ ليس عضواً بالسيرفر: denied', async () => {
      w.addUser('ghost');
      const id = req({ actorId: 'ghost' });
      await run();
      expect(row(id).status).toBe('denied');
    });
    test('الحظر يتطلب رتبة الحظر: مشرف بصلاحية MODERATION_ROLE_IDS فقط يطرد لكن لا يحظر', async () => {
      cfg.setConfig('guildA', 'MODERATION_ROLE_IDS', ['roleMod']);
      cfg.setConfig('guildA', 'MODERATION_BAN_ROLE_IDS', ['roleBan']);
      w.makeMember('guildA', 'm2', { position: 10, roleIds: ['roleMod'] });
      const kick = req({ actorId: 'm2', action: 'kick' });
      const ban = req({ actorId: 'm2', action: 'ban' });
      await run();
      expect(row(kick).status).toBe('done');
      expect(row(ban).status).toBe('denied');
      expect(w.calls.ban).toHaveLength(0);
    });
  });

  describe('الإجراءات (نفس دوال الأوامر)', () => {
    test('warn: done مع رقم الحالة، والتحذير والحالة مسجّلان', async () => {
      const id = req();
      await run();
      expect(row(id)).toMatchObject({ status: 'done' });
      expect(row(id).result_text).toMatch(/Case #\d+/);
      expect(row(id).case_number).toBeGreaterThan(0);
      expect(db.db.prepare('SELECT COUNT(*) c FROM warnings').get().c).toBe(1);
    });
    test('ban مؤقت (duration_input=7d): done وصف temp_bans بنهاية صحيحة', async () => {
      const id = req({ action: 'ban', durationInput: '7d' });
      await run();
      expect(row(id).status).toBe('done');
      const t = db.db.prepare('SELECT * FROM temp_bans').get();
      expect(t.expires_at - Date.now()).toBeGreaterThan(6.9 * DAY);
      expect(w.calls.ban[0].reason).toContain(new Date(t.expires_at).toISOString());
    });
    test('ban دائم بلا مدة، timeout بمدة، untimeout، kick', async () => {
      const ids = [req({ action: 'ban', targetUserId: 'target' }), req({ action: 'timeout', durationInput: '30m' }), req({ action: 'untimeout' }), req({ action: 'kick' })];
      w.makeMember('guildA', 'target', { position: 5 });
      await run();
      expect(ids.map(i => row(i).status)).toEqual(['done', 'done', 'done', 'done']);
      expect(db.db.prepare('SELECT COUNT(*) c FROM temp_bans').get().c).toBe(0);
      expect(w.calls.timeout[0].ms).toBe(30 * 60000);
      expect(w.calls.untimeout).toHaveLength(1);
      expect(w.calls.kick).toHaveLength(1);
    });
    test('unban: يرفع ويُلغي الحظر المؤقت النشط', async () => {
      await (async () => { const b = req({ action: 'ban', durationInput: '3d' }); await run(); expect(row(b).status).toBe('done'); })();
      const id = req({ action: 'unban' });
      await run();
      expect(row(id).status).toBe('done');
      expect(db.db.prepare('SELECT status FROM temp_bans').get().status).toBe('revoked');
    });
    test('تسلسل الرتب بحساب المنفّذ: مشرف أدنى من الهدف → failed بلا إجراء', async () => {
      w.makeMember('guildA', 'low', { position: 1, admin: true });
      const id = req({ actorId: 'low', action: 'ban', targetUserId: 'boss' });
      await run();
      expect(row(id).status).toBe('failed');
      expect(row(id).result_text).toMatch(/رتبت/);
      expect(w.calls.ban).toHaveLength(0);
    });
    test('نفسه، وتحذير بوت، وحساب غير موجود، وسيرفر غير متاح، ومدة تالفة: failed برسالة', async () => {
      w.addUser('somebot', { bot: true });
      w.makeMember('guildA', 'somebot', { position: 1 });
      const self = req({ targetUserId: 'mod', action: 'kick' });
      const bot = req({ targetUserId: 'somebot', action: 'warn' });
      const none = req({ targetUserId: 'nobody', action: 'warn' });
      const noGuild = db.createModActionRequest({ guildId: 'guildX', actorId: 'mod', action: 'warn', targetUserId: 'target' }).id;
      const badDur = req({ action: 'ban', durationInput: 'غدا' });
      await run();
      for (const id of [self, bot, none, noGuild, badDur]) expect(row(id).status).toBe('failed');
      expect(row(self).result_text).toMatch(/نفسك/);   // رسالة طبقة "نفسه" (لا رسالة تسلسل الرتب المتساوية)
      expect(row(bot).result_text).toMatch(/بوت/);
      expect(w.calls.kick).toHaveLength(0);
      expect(w.calls.ban).toHaveLength(0);
    });
  });

  describe('السلامة', () => {
    test('تنفيذ واحد فقط: دورتان متزامنتان لا تنفّذان الطلب مرتين', async () => {
      const id = req({ action: 'ban' });
      await Promise.all([run(), run()]);
      expect(w.calls.ban).toHaveLength(1);
      expect(row(id).status).toBe('done');
    });
    test('طلب محجوز من طرف آخر (processing حديث) يُتخطى ولا يُنفَّذ', async () => {
      const id = req({ action: 'ban' });
      expect(db.claimModActionRequest(id)).toBe(true);
      await run();
      expect(w.calls.ban).toHaveLength(0);
      expect(row(id).status).toBe('processing');
    });
    test('سباق حقيقي: طرف آخر يحجز الطلب 2 بعد أن قُرئت قائمة المعلّقة وأثناء تنفيذ الطلب 1 — لا يُنفَّذ ثانية', async () => {
      const first = req({ action: 'ban', targetUserId: 'target' });
      w.addUser('victim2'); w.makeMember('guildA', 'victim2', { position: 1 });
      const second = req({ action: 'kick', targetUserId: 'victim2' });
      const g = w.guild('guildA');
      const origCreate = g.bans.create;
      g.bans.create = async (...args) => { db.claimModActionRequest(second); return origCreate(...args); }; // "عامل آخر" يحجز 2 أثناء تنفيذ 1
      await run();
      expect(row(first).status).toBe('done');
      expect(row(second).status).toBe('processing'); // بقي لدى الحاجز الآخر
      expect(w.calls.kick).toHaveLength(0);
    });
    test('عالق قديم (claimed_at منذ 5 دقائق) يُفشَّل بلا إعادة تنفيذ؛ طلب انتظر طويلاً لكن حُجز للتو لا يُمس', async () => {
      const stale = req({ action: 'ban' });
      db.claimModActionRequest(stale);
      db.db.prepare("UPDATE mod_action_requests SET claimed_at = datetime('now','localtime','-5 minutes') WHERE id = ?").run(stale);
      const waited = req({ action: 'kick' });
      db.db.prepare("UPDATE mod_action_requests SET created_at = datetime('now','localtime','-3 hours') WHERE id = ?").run(waited);
      db.claimModActionRequest(waited); // حُجز الآن بعد انتظار 3 ساعات
      await run();
      expect(row(stale)).toMatchObject({ status: 'failed', result_text: 'interrupted' });
      expect(w.calls.ban).toHaveLength(0);
      expect(row(waited).status).toBe('processing'); // قبل إصلاح claimed_at كان سيُفشَّل خطأً
    });
    test('استثناء بإجراء (فشل ديسكورد) لا يوقف الباقي ويُسجَّل failed', async () => {
      w.guild('guildA').failBan = true;
      const a = req({ action: 'ban' });
      const b = req({ action: 'warn' });
      await run();
      expect(row(a).status).toBe('failed');
      expect(row(b).status).toBe('done');
    });
    test('عزل السيرفرات: طلب سيرفر B يُنفَّذ ببيانات B فقط ولا يلمس A', async () => {
      w.makeMember('guildB', 'modB', { position: 10, admin: true });
      w.makeMember('guildB', 'target', { position: 5 });
      const id = db.createModActionRequest({ guildId: 'guildB', actorId: 'modB', action: 'ban', targetUserId: 'target' }).id;
      await run();
      expect(row(id).status).toBe('done');
      expect(w.calls.ban.map(c => c.guildId)).toEqual(['guildB']);
      const cross = db.createModActionRequest({ guildId: 'guildB', actorId: 'mod', action: 'kick', targetUserId: 'target' }).id;
      await run();
      expect(row(cross).status).toBe('denied');
    });
    test('دفعة محدودة بـ 10 لكل دورة', async () => {
      for (let i = 0; i < 12; i++) w.addUser(`t${i}`), w.makeMember('guildA', `t${i}`, { position: 1 }), req({ targetUserId: `t${i}` });
      await run();
      expect(db.db.prepare("SELECT COUNT(*) c FROM mod_action_requests WHERE status = 'done'").get().c).toBe(10);
      await run();
      expect(db.db.prepare("SELECT COUNT(*) c FROM mod_action_requests WHERE status = 'done'").get().c).toBe(12);
    });
  });
});

describe('طلبات الإشراف — قاعدة البيانات', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));
  const mk = (o = {}) => db.createModActionRequest({ guildId: 'guildA', actorId: 'a1', action: 'ban', targetUserId: 't1', ...o });

  test('ضغطتان متتاليتان: الثانية duplicate بلا صف جديد؛ بعد الانتهاء يُسمح من جديد', () => {
    const first = mk();
    expect(first).toMatchObject({ duplicate: false, full: false });
    expect(mk()).toMatchObject({ id: null, duplicate: true });
    expect(db.db.prepare('SELECT COUNT(*) c FROM mod_action_requests').get().c).toBe(1);
    db.finishModActionRequest(first.id, 'done', 'ok', 1);
    expect(mk().id).not.toBeNull();
  });
  test('التكرار لكل (سيرفر، منفّذ، إجراء، هدف): الاختلاف بأي منها مسموح', () => {
    mk();
    expect(mk({ actorId: 'a2' }).id).not.toBeNull();
    expect(mk({ action: 'kick' }).id).not.toBeNull();
    expect(mk({ targetUserId: 't2' }).id).not.toBeNull();
    expect(mk({ guildId: 'guildB' }).id).not.toBeNull();
  });
  test('سقف 50 طلباً معلّقاً لكل سيرفر', () => {
    for (let i = 0; i < 50; i++) expect(mk({ targetUserId: `t${i}` }).id).not.toBeNull();
    expect(mk({ targetUserId: 'overflow' })).toMatchObject({ id: null, full: true });
    expect(mk({ guildId: 'guildB' }).id).not.toBeNull(); // سيرفر آخر لا يتأثر
  });
  test('getModActionRequests مقيّدة بالسيرفر والأحدث أولاً', () => {
    mk({ targetUserId: 'a' }); mk({ targetUserId: 'b' }); mk({ guildId: 'guildB', targetUserId: 'c' });
    expect(db.getModActionRequests('guildA').map(r => r.target_user_id)).toEqual(['b', 'a']);
  });
  test('getTempBansForGuild: النشطة أولاً (الأقرب انتهاءً) ثم المنتهية، ومقيّدة بالسيرفر', () => {
    const now = Date.now();
    const a = db.createTempBan('guildA', 'u1', now + 5 * DAY, 'm', 'r');
    const b = db.createTempBan('guildA', 'u2', now + 1 * DAY, 'm', 'r');
    const c = db.createTempBan('guildA', 'u3', now - DAY, 'm', 'r'); db.finishTempBan(c, 'expired');
    db.createTempBan('guildB', 'u4', now + DAY, 'm', 'r');
    expect(db.getTempBansForGuild('guildA').map(r => r.id)).toEqual([b, a, c]);
  });
});
