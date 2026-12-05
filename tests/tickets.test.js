const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('database.js — دورة حياة التذكرة', () => {
  let db;
  let tmpPath;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
  });

  afterEach(() => {
    cleanupTestDb(tmpPath);
  });

  test('createTicket ينشئ تذكرة بحالة open افتراضياً', () => {
    const id = db.createTicket('guildA', 'chan1', 'user1', 'مشكلة بالدفع');
    const ticket = db.getTicketById(id);
    expect(ticket.status).toBe('open');
    expect(ticket.guild_id).toBe('guildA');
    expect(ticket.claimed_by).toBeNull();
  });

  test('claimTicket ينجح فقط لو التذكرة لسا open', () => {
    const id = db.createTicket('guildA', 'chan1', 'user1');
    const firstClaim = db.claimTicket(id, 'staff1');
    expect(firstClaim).toBe(true);
    expect(db.getTicketById(id).status).toBe('claimed');
    expect(db.getTicketById(id).claimed_by).toBe('staff1');
  });

  test('claimTicket يفشل لو حاول موظف ثاني يستلم تذكرة مُستلمة بالفعل', () => {
    const id = db.createTicket('guildA', 'chan1', 'user1');
    db.claimTicket(id, 'staff1');
    const secondClaim = db.claimTicket(id, 'staff2');
    expect(secondClaim).toBe(false);
    expect(db.getTicketById(id).claimed_by).toBe('staff1');
  });

  test('closeTicket يفشل لو التذكرة مغلقة أصلاً (يمنع منح نقاط مضاعفة عند إعادة محاولة الإغلاق)', () => {
    const id = db.createTicket('guildA', 'chan1', 'user1');
    db.claimTicket(id, 'staff1');
    const firstClose = db.closeTicket(id, 'staff1');
    expect(firstClose).toBe(true);

    const secondClose = db.closeTicket(id, 'staff1');
    expect(secondClose).toBe(false);
  });
});

describe('database.js — نقاط استلام التذاكر (يحاكي منطق ticketHandler.js دون discord.js)', () => {
  let db;
  let tmpPath;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
  });

  afterEach(() => {
    cleanupTestDb(tmpPath);
  });

  function simulateAwardClaimPoints(staffUserId, guildId, ticketId, claimPoints) {
    if (claimPoints <= 0) return null;
    return db.addPoints(staffUserId, guildId, claimPoints, `استلام تذكرة #${ticketId}`, null);
  }

  test('لا نقاط تُمنح لو TICKET_CLAIM_POINTS = 0 (الإعداد الافتراضي — الميزة معطّلة)', () => {
    const id = db.createTicket('guildA', 'chan1', 'user1');
    db.claimTicket(id, 'staff1');

    const result = simulateAwardClaimPoints('staff1', 'guildA', id, 0);
    expect(result).toBeNull();
    expect(db.getUser('staff1', 'guildA').points).toBe(0);
  });

  test('نقاط تُمنح لصاحب الاستلام فقط عند الإغلاق، مو موظف ثاني', () => {
    const id = db.createTicket('guildA', 'chan1', 'user1');
    db.claimTicket(id, 'staff1');
    db.closeTicket(id, 'staff1');

    const ticket = db.getTicketById(id);
    simulateAwardClaimPoints(ticket.claimed_by, 'guildA', id, 5);

    expect(db.getUser('staff1', 'guildA').points).toBe(5);
    expect(db.getUser('staff2', 'guildA').points).toBe(0);
  });

  test('نقاط الاستلام معزولة بين السيرفرات مثل أي نقاط ثانية', () => {
    const idA = db.createTicket('guildA', 'chan1', 'user1');
    db.claimTicket(idA, 'staff1');
    simulateAwardClaimPoints('staff1', 'guildA', idA, 10);

    // نفس الموظف بسيرفر ثاني ما يفترض يكون عنده نقاط من الأول
    expect(db.getUser('staff1', 'guildA').points).toBe(10);
    expect(db.getUser('staff1', 'guildB').points).toBe(0);
  });

  test('point_history يسجّل سبب واضح مربوط برقم التذكرة (للمراجعة لاحقاً)', () => {
    const id = db.createTicket('guildA', 'chan1', 'user1');
    db.claimTicket(id, 'staff1');
    simulateAwardClaimPoints('staff1', 'guildA', id, 5);

    const history = db.getGuildPointHistory('guildA', 10);
    const entry = history.find(h => h.user_id === 'staff1');
    expect(entry).toBeDefined();
    expect(entry.reason).toContain(String(id));
  });
});
