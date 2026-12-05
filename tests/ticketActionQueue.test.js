const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('طابور إجراءات التذاكر', () => {
  let db, tmpPath, cfg, queue;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    cfg = require('../utils/configResolver'); queue = require('../utils/ticketActionQueue');
    cfg.setConfig('guildA', 'TICKET_STAFF_ROLE_ID', 'staffRole');
    cfg.setConfig('guildA', 'TICKET_CATEGORY_ID', 'cat1');
  });
  afterEach(() => cleanupTestDb(tmpPath));

  const ticket = (o = {}) => Number(db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, status, closed_at) VALUES (?, ?, ?, ?, datetime('now','localtime'))")
    .run(o.guild || 'guildA', o.channel ?? `c${Math.random()}`, o.user || 'owner1', o.status || 'closed').lastInsertRowid);
  const row = (id) => db.db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
  const req = (id) => db.db.prepare('SELECT * FROM ticket_action_requests WHERE id = ?').get(id);

  function world({ actorStaff = true, actorInGuild = true, failCreate = false } = {}) {
    const created = [];
    const members = new Map([['owner1', { id: 'owner1', user: { username: 'owner1' } }]]);
    if (actorInGuild) members.set('dash', { id: 'dash', user: { id: 'dash' }, permissions: { has: () => false }, roles: { cache: { has: (r) => actorStaff && r === 'staffRole' } }, guild: { id: 'guildA' } });
    const guild = {
      id: 'guildA', name: 'G',
      channels: {
        cache: new Map([['cat1', { id: 'cat1' }]]),
        create: async (o) => { if (failCreate) throw new Error('nope'); const ch = { id: `new${created.length + 1}`, send: jest.fn(async () => {}), toString() { return `<#${this.id}>`; }, opts: o }; created.push(ch); return ch; },
      },
      members: { fetch: async (id) => { if (!members.has(id)) throw new Error('Unknown'); return members.get(id); } },
    };
    const client = { user: { id: 'bot1' }, guilds: { fetch: async (id) => { if (id !== 'guildA') throw new Error('Unknown Guild'); return guild; } } };
    return { client, created };
  }

  test('نجاح: يُحجز، يُعاد فتح التذكرة بروم جديد، والطلب done', async () => {
    const id = ticket();
    const { id: rid } = db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash', ticketId: id, action: 'reopen' });
    const w = world();
    await queue.processTicketActionQueue(w.client);
    expect(req(rid).status).toBe('done');
    expect(row(id)).toMatchObject({ status: 'open' });
    expect(w.created).toHaveLength(1);
  });

  test('منفّذ ليس طاقم تذاكر: denied بلا أي تغيير', async () => {
    const id = ticket();
    const { id: rid } = db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash', ticketId: id, action: 'reopen' });
    const w = world({ actorStaff: false });
    await queue.processTicketActionQueue(w.client);
    expect(req(rid).status).toBe('denied');
    expect(row(id).status).toBe('closed');
    expect(w.created).toHaveLength(0);
  });

  test('منفّذ غادر السيرفر: denied', async () => {
    const id = ticket();
    const { id: rid } = db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash', ticketId: id, action: 'reopen' });
    await queue.processTicketActionQueue(world({ actorInGuild: false }).client);
    expect(req(rid).status).toBe('denied');
    expect(row(id).status).toBe('closed');
  });

  test('طلب بسيرفر A لتذكرة تتبع سيرفر B: failed ولا تُفتح', async () => {
    const other = ticket({ guild: 'guildB' });
    const { id: rid } = db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash', ticketId: other, action: 'reopen' });
    const w = world();
    await queue.processTicketActionQueue(w.client);
    expect(req(rid).status).toBe('failed');
    expect(row(other).status).toBe('closed');
    expect(w.created).toHaveLength(0);
  });

  test('فشل إنشاء الروم: failed والتذكرة تبقى مغلقة (تراجع كامل)', async () => {
    const id = ticket();
    const { id: rid } = db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash', ticketId: id, action: 'reopen' });
    await queue.processTicketActionQueue(world({ failCreate: true }).client);
    expect(req(rid).status).toBe('failed');
    expect(req(rid).result_text).toMatch(/صلاحيات البوت/);
    expect(row(id).status).toBe('closed');
  });

  test('معطّلة (TICKET_REOPEN_DAYS=0): failed برسالة واضحة', async () => {
    cfg.setConfig('guildA', 'TICKET_REOPEN_DAYS', 0);
    const id = ticket();
    const { id: rid } = db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash', ticketId: id, action: 'reopen' });
    await queue.processTicketActionQueue(world().client);
    expect(req(rid)).toMatchObject({ status: 'failed' });
    expect(req(rid).result_text).toMatch(/معطّلة/);
  });

  test('تنفيذ مرة واحدة: دورتان متتاليتان لا تفتحان روماً ثانياً', async () => {
    const id = ticket();
    db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash', ticketId: id, action: 'reopen' });
    const w = world();
    await queue.processTicketActionQueue(w.client);
    await queue.processTicketActionQueue(w.client);
    expect(w.created).toHaveLength(1);
  });

  test('الحجز ذري: الثاني يفشل', () => {
    const id = ticket();
    const { id: rid } = db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash', ticketId: id, action: 'reopen' });
    expect(db.claimTicketActionRequest(rid)).toBe(true);
    expect(db.claimTicketActionRequest(rid)).toBe(false);
  });

  test('طلب تكراري لنفس التذكرة مرفوض ما دام قيد التنفيذ، ويُقبل بعد إنجازه', () => {
    const id = ticket();
    expect(db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash', ticketId: id, action: 'reopen' }).id).toBeTruthy();
    expect(db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash2', ticketId: id, action: 'reopen' })).toMatchObject({ id: null, duplicate: true });
  });

  test('سقف الطلبات المعلّقة لكل سيرفر، ولا يمنع سيرفراً آخر', () => {
    for (let i = 0; i < 20; i++) db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash', ticketId: 1000 + i, action: 'reopen' });
    expect(db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash', ticketId: 5000, action: 'reopen' })).toMatchObject({ id: null, full: true });
    expect(db.createTicketActionRequest({ guildId: 'guildB', actorId: 'dash', ticketId: 5000, action: 'reopen' }).id).toBeTruthy();
  });

  test('طلب عالق processing يُفشَّل ولا يُعاد تنفيذه', async () => {
    const id = ticket();
    const { id: rid } = db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash', ticketId: id, action: 'reopen' });
    db.claimTicketActionRequest(rid);
    db.db.prepare("UPDATE ticket_action_requests SET claimed_at = datetime('now','localtime','-10 minutes') WHERE id = ?").run(rid);
    const w = world();
    await queue.processTicketActionQueue(w.client);
    expect(req(rid)).toMatchObject({ status: 'failed', result_text: 'interrupted' });
    expect(w.created).toHaveLength(0);
  });

  test('getLatestTicketActionRequests مقيّد بالسيرفر', () => {
    const id = ticket();
    db.createTicketActionRequest({ guildId: 'guildA', actorId: 'dash', ticketId: id, action: 'reopen' });
    expect(db.getLatestTicketActionRequests('guildA', [id]).get(id)).toBeTruthy();
    expect(db.getLatestTicketActionRequests('guildB', [id]).size).toBe(0);
  });

  test('ready.js يسجّل الوظيفة TicketActionQueue', () => {
    expect(require('fs').readFileSync(require('path').join(__dirname, '../events/ready.js'), 'utf8')).toMatch(/runJob\('TicketActionQueue'/);
  });
});
