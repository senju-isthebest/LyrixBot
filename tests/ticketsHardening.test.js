const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('Tickets — حجز ذري لفتح التذكرة', () => {
  let db, tmpPath, handler, cfg;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    cfg = require('../utils/configResolver');
    cfg.setConfig('guildA', 'TICKET_CATEGORY_ID', '999999999999999999');
    handler = require('../utils/ticketHandler');
  });
  afterEach(() => cleanupTestDb(tmpPath));

  function makeInteraction({ user = 'u1', guildId = 'guildA', failCreate = false, created = [], delay = 40 } = {}) {
    const replies = [];
    const guild = {
      id: guildId, name: 'G',
      channels: {
        cache: new Map(),
        create: async (opts) => {
          await new Promise(r => setTimeout(r, delay));
          if (failCreate) throw new Error('Missing Permissions');
          const ch = { id: String(100000000000000000n + BigInt(created.length)), send: async () => {}, toString() { return `<#${this.id}>`; }, opts };
          created.push(ch); return ch;
        },
      },
    };
    return {
      replies, created,
      interaction: {
        guildId, guild, user: { id: user, username: user, tag: `${user}#0` }, client: { user: { id: 'bot1' } },
        reply: async (m) => { replies.push(m.content); },
        deferReply: async () => {},
        editReply: async (m) => { replies.push(m.content); },
      },
    };
  }
  const tickets = (u = 'u1') => db.db.prepare("SELECT * FROM tickets WHERE user_id = ? ORDER BY id").all(u);

  test('ضغطتان متزامنتان من نفس العضو → روم واحد وتذكرة واحدة (قبل الإصلاح: اثنتان)', async () => {
    const created = [];
    const a = makeInteraction({ created }), b = makeInteraction({ created });
    await Promise.all([handler.openTicket(a.interaction), handler.openTicket(b.interaction)]);
    expect(created).toHaveLength(1);
    expect(tickets()).toHaveLength(1);
    expect(tickets()[0].channel_id).toBe(created[0].id);
    expect([...a.replies, ...b.replies].some(r => /عندك تذكرة|جاري فتح/.test(r))).toBe(true);
  });

  test('عضوان مختلفان لا يحجب أحدهما الآخر', async () => {
    const created = [];
    await Promise.all([handler.openTicket(makeInteraction({ user: 'u1', created }).interaction), handler.openTicket(makeInteraction({ user: 'u2', created }).interaction)]);
    expect(created).toHaveLength(2);
  });

  test('فشل إنشاء الروم يحرّر الحجز فيقدر العضو يعيد المحاولة', async () => {
    const bad = makeInteraction({ failCreate: true });
    await handler.openTicket(bad.interaction);
    expect(tickets()).toHaveLength(0);
    const ok = makeInteraction();
    await handler.openTicket(ok.interaction);
    expect(ok.created).toHaveLength(1);
    expect(tickets()).toHaveLength(1);
  });

  test('حجز معلّق (العملية انقطعت) أقدم من دقيقتين لا يحجب العضو للأبد', async () => {
    db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, created_at) VALUES ('guildA','','u1', datetime('now','localtime','-5 minutes'))").run();
    const t = makeInteraction();
    await handler.openTicket(t.interaction);
    expect(t.created).toHaveLength(1);
  });

  test('حجز طازج (أقل من دقيقتين) يحجب فعلاً', async () => {
    db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id) VALUES ('guildA','','u1')").run();
    const t = makeInteraction();
    await handler.openTicket(t.interaction);
    expect(t.created).toHaveLength(0);
  });

  test('تذكرة مغلقة سابقة لا تمنع فتح جديدة', async () => {
    db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, status) VALUES ('guildA','123','u1','closed')").run();
    const t = makeInteraction();
    await handler.openTicket(t.interaction);
    expect(t.created).toHaveLength(1);
  });

  test('قسم تابع لسيرفر آخر لا يُستخدم (فئة/رتبة غريبة) ويُفتح تذكرة عامة', async () => {
    const foreign = db.addTicketDepartment('guildB', 'قسم B', null, '111111111111111111', '222222222222222222');
    const t = makeInteraction();
    await handler.openTicket(t.interaction, foreign);
    expect(t.created).toHaveLength(1);
    const overwriteIds = t.created[0].opts.permissionOverwrites.map(o => o.id);
    expect(overwriteIds).not.toContain('222222222222222222');
    expect(t.created[0].opts.parent).not.toBe('111111111111111111');
    expect(db.db.prepare('SELECT department_id FROM tickets').get().department_id).toBeNull();
  });

  test('قسم السيرفر نفسه يُستخدم كالمعتاد', async () => {
    const own = db.addTicketDepartment('guildA', 'قسم A', null, null, '333333333333333333');
    const t = makeInteraction();
    await handler.openTicket(t.interaction, own);
    expect(t.created[0].opts.permissionOverwrites.map(o => o.id)).toContain('333333333333333333');
    expect(db.db.prepare('SELECT department_id FROM tickets').get().department_id).toBe(own);
  });
});

describe('Tickets — موظفو القسم', () => {
  let db, tmpPath, handler;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); handler = require('../utils/ticketHandler'); });
  afterEach(() => cleanupTestDb(tmpPath));

  const member = (roleIds, guildId = 'guildA') => ({
    id: 'm1', guild: { id: guildId }, permissions: { has: () => false },
    roles: { cache: { has: (id) => roleIds.includes(id) } },
  });

  test('عضو رتبة القسم يُعدّ موظفاً لتذاكر قسمه فقط', () => {
    const deptA = db.addTicketDepartment('guildA', 'A', null, null, 'roleA');
    const deptB = db.addTicketDepartment('guildA', 'B', null, null, 'roleB');
    const ticketA = { id: 1, department_id: deptA }, ticketB = { id: 2, department_id: deptB };
    const m = member(['roleA']);
    expect(handler.isTicketStaff(m, ticketA)).toBe(true);
    expect(handler.isTicketStaff(m, ticketB)).toBe(false);
    expect(handler.isTicketStaff(m)).toBe(false); // بلا تذكرة: السلوك القديم
    expect(handler.isTicketStaff(m, { id: 3, department_id: null })).toBe(false);
  });

  test('رتبة قسم من سيرفر آخر لا تمنح صفة موظف', () => {
    const foreign = db.addTicketDepartment('guildB', 'B', null, null, 'roleX');
    expect(handler.isTicketStaff(member(['roleX']), { id: 1, department_id: foreign })).toBe(false);
  });
});

describe('Tickets — استبيان الرضا', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));
  const mk = (status = 'closed', user = 'u1', guild = 'guildA') => Number(db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, status) VALUES (?, '5', ?, ?)").run(guild, user, status).lastInsertRowid);

  test('تقييم واحد لكل تذكرة مغلقة؛ التكرار يُرفض', () => {
    const id = mk();
    expect(db.addTicketSurvey(id, 'guildA', 'u1', 5)).not.toBeNull();
    expect(db.addTicketSurvey(id, 'guildA', 'u1', 1)).toBeNull();
    expect(db.db.prepare('SELECT COUNT(*) c, MIN(rating) r FROM ticket_surveys').get()).toEqual({ c: 1, r: 5 });
  });
  test('لا تقييم لتذكرة مفتوحة، ولا من غير صاحبها، ولا بسيرفر خاطئ، ولا خارج 1-5', () => {
    expect(db.addTicketSurvey(mk('open'), 'guildA', 'u1', 5)).toBeNull();
    const id = mk();
    expect(db.addTicketSurvey(id, 'guildA', 'intruder', 5)).toBeNull();
    expect(db.addTicketSurvey(id, 'guildB', 'u1', 5)).toBeNull();
    expect(db.addTicketSurvey(id, 'guildA', 'u1', 0)).toBeNull();
    expect(db.addTicketSurvey(id, 'guildA', 'u1', 6)).toBeNull();
    expect(db.db.prepare('SELECT COUNT(*) c FROM ticket_surveys').get().c).toBe(0);
  });
});
