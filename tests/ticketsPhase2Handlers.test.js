const { Collection } = require('discord.js');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const BOT = 'bot1';

function makeGuild({ guildId = 'guildA', members = ['owner1'], failCreate = false } = {}) {
  const created = [];
  const memberMap = new Map(members.map(id => [id, { id, user: { id, username: `user_${id}` } }]));
  const guild = {
    id: guildId, name: 'G',
    channels: {
      cache: new Map([['cat1', { id: 'cat1' }]]),
      create: async (opts) => {
        await new Promise(r => setTimeout(r, 25));
        if (failCreate) throw new Error('Missing Permissions');
        const sends = [];
        const ch = { id: `chan${created.length + 1}`, sends, opts, send: jest.fn(async (p) => { sends.push(p); }) };
        created.push(ch); return ch;
      },
    },
    members: { fetch: async (id) => { if (!memberMap.has(id)) throw new Error('Unknown Member'); return memberMap.get(id); } },
  };
  return { guild, created, client: { user: { id: BOT } } };
}

describe('إعادة فتح التذاكر', () => {
  let db, tmpPath, handler, cfg;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    cfg = require('../utils/configResolver'); handler = require('../utils/ticketHandler');
    cfg.setConfig('guildA', 'TICKET_CATEGORY_ID', 'cat1');
    cfg.setConfig('guildA', 'TICKET_STAFF_ROLE_ID', 'staffRole');
  });
  afterEach(() => cleanupTestDb(tmpPath));

  const closedTicket = (o = {}) => {
    const { user = 'owner1', hoursAgo = 2, claimedBy = null, channel = 'oldChan', department = null, guild = 'guildA' } = o;
    return Number(db.db.prepare(`
      INSERT INTO tickets (guild_id, channel_id, user_id, status, claimed_by, closed_by, closed_at, department_id)
      VALUES (?, ?, ?, 'closed', ?, 'humanMod', datetime('now','localtime', ?), ?)
    `).run(guild, channel, user, claimedBy, `-${hoursAgo} hours`, department).lastInsertRowid);
  };
  const row = (id) => db.db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
  const reopen = (w, id) => handler.reopenTicket({ guild: w.guild, client: w.client, ticketId: id, requestedByMention: '<@staff1>' });

  test('نجاح: روم جديد بصلاحيات (الجميع محجوب، صاحب التذكرة، البوت، رتبة الطاقم)، التذكرة مفتوحة بالقناة الجديدة، والنسخة السابقة مرفقة', async () => {
    const id = closedTicket({ claimedBy: 'staff9' });
    db.saveTicketTranscript(id, 'guildA', 'سجل المحادثة السابقة');
    const w = makeGuild();
    const res = await reopen(w, id);
    expect(res).toMatchObject({ ok: true });
    expect(w.created).toHaveLength(1);
    const ids = w.created[0].opts.permissionOverwrites.map(o => o.id);
    expect(ids).toEqual(expect.arrayContaining(['guildA', 'owner1', BOT, 'staffRole']));
    expect(w.created[0].opts.parent).toBe('cat1');
    expect(row(id)).toMatchObject({ status: 'open', channel_id: w.created[0].id, claimed_by: null, reopen_count: 1 });
    const msg = w.created[0].sends[0];
    expect(msg.content).toContain('<@owner1>');
    expect(msg.files).toHaveLength(1);
    expect(JSON.stringify(msg.embeds[0].data)).toContain('<@staff1>');
    expect(msg.components).toHaveLength(1); // أزرار التحكم (استلام/إغلاق)
  });

  test('بدون نسخة سابقة: يعمل بلا مرفق', async () => {
    const id = closedTicket();
    const w = makeGuild();
    expect((await reopen(w, id)).ok).toBe(true);
    expect(w.created[0].sends[0].files).toHaveLength(0);
  });

  test('قسم التذكرة: فئة ورتبة القسم هي المستخدمة', async () => {
    const dept = db.addTicketDepartment('guildA', 'قسم', null, 'cat1', 'deptRole');
    const id = closedTicket({ department: dept });
    const w = makeGuild();
    await reopen(w, id);
    const ids = w.created[0].opts.permissionOverwrites.map(o => o.id);
    expect(ids).toContain('deptRole');
    expect(ids).not.toContain('staffRole');
  });

  test.each([
    ['معطّلة (TICKET_REOPEN_DAYS=0)', (db, cfg) => cfg.setConfig('guildA', 'TICKET_REOPEN_DAYS', 0), 'disabled'],
  ])('%s', async (_n, setup, reason) => {
    setup(db, cfg);
    const id = closedTicket();
    const res = await reopen(makeGuild(), id);
    expect(res).toEqual({ ok: false, reason });
    expect(row(id).status).toBe('closed');
  });

  test('الأسباب: غير موجودة/سيرفر آخر، ليست مغلقة، خارج النافذة، حد الفتح، صاحبها غادر', async () => {
    const w = makeGuild();
    expect(await reopen(w, 99999)).toEqual({ ok: false, reason: 'notFound' });
    const other = closedTicket({ guild: 'guildB' });
    expect(await reopen(w, other)).toEqual({ ok: false, reason: 'notFound' });
    const open = Number(db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id) VALUES ('guildA','x','u7')").run().lastInsertRowid);
    expect(await reopen(w, open)).toEqual({ ok: false, reason: 'notClosed' });
    const old = closedTicket({ hoursAgo: 24 * 10, user: 'owner1' });
    expect(await reopen(w, old)).toEqual({ ok: false, reason: 'expired' });
    db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id) VALUES ('guildA','y','owner1')").run(); // مفتوحة لنفس العضو
    const limited = closedTicket({ user: 'owner1', hoursAgo: 1 });
    expect(await reopen(w, limited)).toEqual({ ok: false, reason: 'limit' });
    const gone = closedTicket({ user: 'leftUser', hoursAgo: 1 });
    expect(await reopen(w, gone)).toEqual({ ok: false, reason: 'ownerLeft' });
    expect(row(gone).status).toBe('closed');
    expect(w.created).toHaveLength(0);
  });

  test('غير مضبوطة الفئة: noCategory بلا تغيير', async () => {
    db.db.prepare("DELETE FROM config_overrides WHERE key = 'TICKET_CATEGORY_ID'").run();
    const id = closedTicket();
    expect(await reopen(makeGuild(), id)).toEqual({ ok: false, reason: 'noCategory' });
    expect(row(id).status).toBe('closed');
  });

  test('فشل إنشاء الروم: تراجع كامل — تعود مغلقة كما كانت وبلا عدّاد إعادة فتح', async () => {
    const id = closedTicket({ claimedBy: 'staff9' });
    const snapshot = row(id);
    const res = await reopen(makeGuild({ failCreate: true }), id);
    expect(res).toEqual({ ok: false, reason: 'channelFailed' });
    expect(row(id)).toEqual(snapshot);
  });

  test('طلبان متزامنان لنفس التذكرة: روم واحد فقط', async () => {
    const id = closedTicket();
    const w = makeGuild();
    const [a, b] = await Promise.all([reopen(w, id), reopen(w, id)]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(w.created).toHaveLength(1);
    expect(row(id).reopen_count).toBe(1);
  });

  test('حد التذاكر: تذكرتان مغلقتان لنفس العضو تُعاد فتحهما معاً → واحدة فقط (حد 1)', async () => {
    const a = closedTicket({ channel: 'a' }); const b = closedTicket({ channel: 'b' });
    const w = makeGuild();
    const results = await Promise.all([reopen(w, a), reopen(w, b)]);
    expect(results.filter(r => r.ok)).toHaveLength(1);
    expect(w.created).toHaveLength(1);
  });
});

describe('نقاط الاستلام مرة واحدة عبر عمر التذكرة', () => {
  let db, tmpPath, handler, cfg;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); cfg = require('../utils/configResolver'); handler = require('../utils/ticketHandler'); cfg.setConfig('guildA', 'TICKET_CLAIM_POINTS', 7); });
  afterEach(() => cleanupTestDb(tmpPath));

  async function closeOnce(id) {
    const ticket = db.getTicketById(id);
    const guild = { id: 'guildA', name: 'G', channels: { cache: new Map() }, members: { cache: new Map(), fetch: async () => null } };
    const client = { user: { id: BOT }, users: { fetch: async () => null } };
    await handler.finalizeTicketClose({ guild, channel: null, client, ticket, closedByMention: '<@m>', deleteDelayMs: 0 });
  }

  test('إغلاق → إعادة فتح → استلام → إغلاق: النقاط تُمنح مرة واحدة فقط', async () => {
    const id = Number(db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, status, claimed_by) VALUES ('guildA','c1','owner1','claimed','staff1')").run().lastInsertRowid);
    db.closeTicket(id, 'm'); await closeOnce(id);
    expect(db.getUser('staff1', 'guildA').points).toBe(7);
    db.reopenTicketClaim(id, 'guildA', 3, 7); db.attachTicketChannel(id, 'c2');
    db.claimTicket(id, 'staff1');                       // نفس الموظف يستلمها من جديد
    db.closeTicket(id, 'm'); await closeOnce(id);
    expect(db.getUser('staff1', 'guildA').points).toBe(7); // قبل الإصلاح: 14
  });

  test('تذكرتان مختلفتان: كل واحدة تمنح نقاطها', async () => {
    const mk = (c) => Number(db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, status, claimed_by) VALUES ('guildA', ?, 'o', 'claimed', 'staff1')").run(c).lastInsertRowid);
    const a = mk('a'), b = mk('b');
    for (const id of [a, b]) { db.closeTicket(id, 'm'); await closeOnce(id); }
    expect(db.getUser('staff1', 'guildA').points).toBe(14);
  });
});

describe('أول رد من الطاقم (SLA)', () => {
  let db, tmpPath, job, cfg;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); cfg = require('../utils/configResolver'); job = require('../utils/ticketInactivity'); cfg.setConfig('guildA', 'TICKET_STAFF_ROLE_ID', 'staffRole'); });
  afterEach(() => cleanupTestDb(tmpPath));

  const mkTicket = (o = {}) => Number(db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, status, department_id) VALUES ('guildA', ?, 'owner1', ?, ?)").run(o.channel || 'c1', o.status || 'open', o.department || null).lastInsertRowid);
  const msg = (authorId, roles = [], channelId = 'c1') => ({
    author: { id: authorId, bot: false }, guild: { id: 'guildA' }, channel: { id: channelId },
    member: { id: authorId, permissions: { has: () => false }, roles: { cache: { has: (r) => roles.includes(r) } }, guild: { id: 'guildA' } },
  });
  const frt = (id) => db.db.prepare('SELECT first_response_at f FROM tickets WHERE id = ?').get(id).f;

  test('رسالة عضو طاقم تسجّل أول رد؛ الثانية لا تغيّره', () => {
    const id = mkTicket();
    job.recordTicketActivity(msg('s1', ['staffRole']));
    const stamp = frt(id);
    expect(stamp).not.toBeNull();
    db.db.prepare("UPDATE tickets SET first_response_at = '2020-01-01 00:00:00' WHERE id = ?").run(id);
    job.recordTicketActivity(msg('s2', ['staffRole']));
    expect(frt(id)).toBe('2020-01-01 00:00:00');
  });
  test('صاحب التذكرة وغير الطاقم لا يسجّلان أول رد', () => {
    const id = mkTicket();
    job.recordTicketActivity(msg('owner1', ['staffRole']));   // صاحبها حتى لو عنده رتبة الطاقم
    job.recordTicketActivity(msg('randomMember', []));
    expect(frt(id)).toBeNull();
  });
  test('رتبة قسم التذكرة تُحتسب طاقماً لهذي التذكرة فقط', () => {
    const dept = db.addTicketDepartment('guildA', 'D', null, null, 'deptRole');
    const a = mkTicket({ channel: 'c1', department: dept }); const b = mkTicket({ channel: 'c2' });
    job.recordTicketActivity(msg('s1', ['deptRole'], 'c1'));
    job.recordTicketActivity(msg('s1', ['deptRole'], 'c2'));
    expect(frt(a)).not.toBeNull();
    expect(frt(b)).toBeNull();
  });
  test('تذكرة مغلقة أو قناة غير تذكرة: لا شيء', () => {
    const closed = mkTicket({ status: 'closed' });
    job.recordTicketActivity(msg('s1', ['staffRole']));
    job.recordTicketActivity(msg('s1', ['staffRole'], 'notATicket'));
    expect(frt(closed)).toBeNull();
  });
  test('رسالة بلا member (مثلاً حدث ناقص): تحديث النشاط يعمل ولا ينهار', () => {
    const id = mkTicket();
    const m = msg('s1', ['staffRole']); delete m.member;
    expect(() => job.recordTicketActivity(m)).not.toThrow();
    expect(frt(id)).toBeNull();
    expect(db.db.prepare('SELECT last_activity_at a FROM tickets WHERE id = ?').get(id).a).not.toBeNull();
  });
});
