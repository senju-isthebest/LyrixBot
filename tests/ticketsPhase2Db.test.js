const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('أولوية التذاكر وأول رد ونقاط الاستلام وإعادة الفتح (DB)', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  const ago = (h) => `-${h} hours`;
  const add = (o = {}) => {
    const { guild = 'guildA', channel = `c${Math.random().toString(36).slice(2, 8)}`, user = 'u1', status = 'open', createdH = 0, closedH = null, firstH = null, reopenedH = null, priority = 'normal', claimedBy = null } = o;
    return Number(db.db.prepare(`
      INSERT INTO tickets (guild_id, channel_id, user_id, status, claimed_by, priority, created_at, closed_at, first_response_at, reopened_at)
      VALUES (?, ?, ?, ?, ?, ?, datetime('now','localtime', ?),
        ${closedH === null ? 'NULL' : "datetime('now','localtime', ?)"}, ${firstH === null ? 'NULL' : "datetime('now','localtime', ?)"}, ${reopenedH === null ? 'NULL' : "datetime('now','localtime', ?)"})
    `).run(...[guild, channel, user, status, claimedBy, priority, ago(createdH), ...(closedH === null ? [] : [ago(closedH)]), ...(firstH === null ? [] : [ago(firstH)]), ...(reopenedH === null ? [] : [ago(reopenedH)])]).lastInsertRowid);
  };
  const row = (id) => db.db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);

  describe('الأولوية', () => {
    test('الافتراضي normal؛ يضبط القيم الأربع الصالحة فقط', () => {
      const id = add();
      expect(row(id).priority).toBe('normal');
      for (const p of ['low', 'high', 'urgent', 'normal']) { expect(db.setTicketPriority(id, 'guildA', p)).toBe(true); expect(row(id).priority).toBe(p); }
      for (const bad of ['critical', '', null, undefined, 'URGENT', 5]) expect(db.setTicketPriority(id, 'guildA', bad)).toBe(false);
      expect(row(id).priority).toBe('normal');
    });
    test('سيرفر خاطئ أو تذكرة مغلقة = رفض', () => {
      const open = add(); const closed = add({ status: 'closed', closedH: 1 });
      expect(db.setTicketPriority(open, 'guildB', 'high')).toBe(false);
      expect(db.setTicketPriority(closed, 'guildA', 'high')).toBe(false);
      expect(row(open).priority).toBe('normal');
    });
    test('getRecentTickets بفلتر الأولوية، وقيمة فلتر غير صالحة تُتجاهل', () => {
      add({ priority: 'urgent', channel: 'a' }); add({ priority: 'low', channel: 'b' }); add({ guild: 'guildB', priority: 'urgent', channel: 'c' });
      expect(db.getRecentTickets('guildA', 30, { priority: 'urgent' })).toHaveLength(1);
      expect(db.getRecentTickets('guildA', 30, { priority: 'bogus' })).toHaveLength(2);
      expect(db.getRecentTickets('guildA')).toHaveLength(2);
    });
  });

  describe('getTicketByChannel', () => {
    test('مقيّد بالسيرفر ويتجاهل القنوات الفارغة', () => {
      add({ channel: 'chanX' }); add({ channel: '' });
      expect(db.getTicketByChannel('chanX', 'guildA')).toBeTruthy();
      expect(db.getTicketByChannel('chanX', 'guildB')).toBeUndefined();
      expect(db.getTicketByChannel('', 'guildA')).toBeUndefined();
      expect(db.getTicketByChannel(null, 'guildA')).toBeUndefined();
    });
  });

  describe('أول رد ونقاط الاستلام', () => {
    test('markTicketFirstResponse مرة واحدة فقط ولا يعمل على المغلقة', () => {
      const id = add(); const closed = add({ status: 'closed', closedH: 1 });
      expect(db.markTicketFirstResponse(id)).toBe(true);
      const stamp = row(id).first_response_at;
      expect(stamp).not.toBeNull();
      expect(db.markTicketFirstResponse(id)).toBe(false);
      expect(row(id).first_response_at).toBe(stamp);
      expect(db.markTicketFirstResponse(closed)).toBe(false);
    });
    test('claimTicketPointsAward: أول استدعاء يربح، والباقي يُرفض', () => {
      const id = add();
      expect(db.claimTicketPointsAward(id)).toBe(true);
      expect(db.claimTicketPointsAward(id)).toBe(false);
      expect(db.claimTicketPointsAward(id)).toBe(false);
    });
  });

  describe('reopenTicketClaim', () => {
    test('تذكرة مغلقة ضمن النافذة: تصير حجزاً مفتوحاً بدورة جديدة، وتُرجع الصف القديم', () => {
      const id = add({ status: 'closed', closedH: 5, firstH: 20, claimedBy: 'staff1', channel: 'oldChan' });
      db.db.prepare("UPDATE tickets SET closed_by = 'humanMod', last_activity_at = datetime('now','localtime','-6 hours') WHERE id = ?").run(id);
      const before = db.reopenTicketClaim(id, 'guildA', 1, 7);
      expect(before).toMatchObject({ id, status: 'closed', channel_id: 'oldChan', claimed_by: 'staff1', closed_by: 'humanMod' });
      expect(row(id)).toMatchObject({ status: 'open', channel_id: '', closed_at: null, closed_by: null, claimed_by: null, first_response_at: null, last_activity_at: null, inactivity_warned_at: null, reopen_count: 1 });
      expect(row(id).reopened_at).not.toBeNull();
    });
    test('خارج النافذة / سيرفر آخر / ليست مغلقة / نافذة معطّلة(0، تالفة): رفض بلا تغيير', () => {
      const old = add({ status: 'closed', closedH: 24 * 10, channel: 'o' });
      const recent = add({ status: 'closed', closedH: 1, channel: 'r', user: 'u2' });
      const open = add({ channel: 'p', user: 'u3' });
      expect(db.reopenTicketClaim(old, 'guildA', 1, 7)).toBeNull();
      expect(db.reopenTicketClaim(recent, 'guildB', 1, 7)).toBeNull();
      expect(db.reopenTicketClaim(open, 'guildA', 1, 7)).toBeNull();
      for (const bad of [0, -1, NaN, 'abc', null]) expect(db.reopenTicketClaim(recent, 'guildA', 1, bad)).toBeNull();
      expect(row(recent).status).toBe('closed');
      expect(row(old).reopen_count).toBe(0);
    });
    test('حد التذاكر المفتوحة (نفس TICKET_MAX_OPEN_PER_USER): تذكرة مفتوحة أصلاً + حد 1 = رفض؛ حد 2 = نجاح', () => {
      const closed = add({ status: 'closed', closedH: 1, user: 'u1', channel: 'a' });
      add({ user: 'u1', channel: 'b' }); // مفتوحة
      expect(db.reopenTicketClaim(closed, 'guildA', 1, 7)).toBeNull();
      expect(db.reopenTicketClaim(closed, 'guildA', 2, 7)).not.toBeNull();
    });
    test('ذرية: تذكرتان مغلقتان لنفس العضو وحد 1 → واحدة فقط تُفتح', () => {
      const a = add({ status: 'closed', closedH: 1, user: 'u1', channel: 'a' });
      const b = add({ status: 'closed', closedH: 2, user: 'u1', channel: 'b' });
      const results = [db.reopenTicketClaim(a, 'guildA', 1, 7), db.reopenTicketClaim(b, 'guildA', 1, 7)];
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(db.db.prepare("SELECT COUNT(*) c FROM tickets WHERE user_id = 'u1' AND status != 'closed'").get().c).toBe(1);
    });
    test('إعادة فتح مرتين متتاليتين: الثانية مرفوضة لأنها لم تعد مغلقة', () => {
      const id = add({ status: 'closed', closedH: 1 });
      expect(db.reopenTicketClaim(id, 'guildA', 3, 7)).not.toBeNull();
      expect(db.reopenTicketClaim(id, 'guildA', 3, 7)).toBeNull();
      expect(row(id).reopen_count).toBe(1);
    });
    test('revertReopenClaim يعيدها مغلقة كما كانت بالضبط', () => {
      const id = add({ status: 'closed', closedH: 3, firstH: 10, claimedBy: 'staff1', channel: 'oldChan' });
      const snapshot = row(id);
      const before = db.reopenTicketClaim(id, 'guildA', 1, 7);
      expect(db.revertReopenClaim(before)).toBe(true);
      expect(row(id)).toEqual(snapshot);
    });
    test('revertReopenClaim لا يمسّ تذكرة ربطت قناتها بعد الحجز', () => {
      const id = add({ status: 'closed', closedH: 1, channel: 'oldChan' });
      const before = db.reopenTicketClaim(id, 'guildA', 1, 7);
      db.attachTicketChannel(id, 'newChan');
      expect(db.revertReopenClaim(before)).toBe(false);
      expect(row(id)).toMatchObject({ status: 'open', channel_id: 'newChan' });
    });
    test('حجز إعادة فتح طازج لا يُغلق بتنظيف الحجوزات القديمة (يقيس من reopened_at لا created_at)', () => {
      const id = add({ status: 'closed', closedH: 1, user: 'u1', createdH: 24 * 30 });
      db.reopenTicketClaim(id, 'guildA', 2, 7);          // channel_id = '' الآن، created_at عمره 30 يوماً
      const other = db.reserveTicketSlot('guildA', 'u1', 2); // نفس العضو يفتح تذكرة ثانية (ينظّف الحجوزات المعلّقة القديمة)
      expect(other).not.toBeNull();
      expect(row(id).status).toBe('open');               // قبل الإصلاح: كان يُغلق فوراً
    });
  });

  describe('getTicketMetrics', () => {
    test('متوسطات وعدّادات بقيم محسوبة يدوياً', () => {
      // مفتوحة وردّ عليها بعد 30 دقيقة
      add({ createdH: 10, firstH: 9.5, channel: 'a' });
      // مغلقة: أول رد بعد 90 دقيقة، حُلّت بعد 6 ساعات من الإنشاء
      add({ createdH: 20, firstH: 18.5, status: 'closed', closedH: 14, channel: 'b' });
      // مفتوحة بلا رد منذ 5 ساعات
      add({ createdH: 5, channel: 'c' });
      const m = db.getTicketMetrics('guildA', 30, 0);
      expect(m.total).toBe(3);
      expect(m.avgFirstResponse).toBe(60);          // (30 + 90) / 2
      expect(m.avgResolution).toBe(360);            // 6 ساعات
      expect(m.awaitingFirstResponse).toBe(1);
      expect(m.slaBreached).toBeNull();
      expect(m.slaMinutes).toBeNull();
    });
    test('SLA: التي تجاوزت الهدف تُعدّ — المردود عليها متأخراً + المنتظرة فوق الهدف', () => {
      add({ createdH: 10, firstH: 9.5, channel: 'a' });
      add({ createdH: 20, firstH: 18.5, status: 'closed', closedH: 14, channel: 'b' });
      add({ createdH: 5, channel: 'c' });
      add({ createdH: 0.2, channel: 'd' });
      const m = db.getTicketMetrics('guildA', 30, 60);
      expect(m.slaBreached).toBe(2);
      expect(m.slaMinutes).toBe(60);
    });
    test('نافذة الأيام، وإعادة الفتح تبدأ العدّاد من reopened_at، وعزل السيرفرات، وفارغ = null', () => {
      add({ createdH: 24 * 40, firstH: 24 * 40 - 1, channel: 'old' });                         // خارج 30 يوماً
      add({ createdH: 24 * 40, reopenedH: 2, firstH: 1.5, channel: 'reopened' });               // البداية = إعادة الفتح، الرد بعد 30 د
      add({ guild: 'guildB', createdH: 1, firstH: 0.5, channel: 'other' });
      const m = db.getTicketMetrics('guildA', 30, 0);
      expect(m.total).toBe(1);
      expect(m.avgFirstResponse).toBe(30);
      const empty = db.getTicketMetrics('guildX', 30, 0);
      expect(empty).toMatchObject({ total: 0, avgFirstResponse: null, avgResolution: null, awaitingFirstResponse: 0 });
    });
    test('المفتوحة حسب الأولوية: كل المفتوحة بالسيرفر (لا النافذة)، تتجاهل المغلقة والحجوزات', () => {
      add({ priority: 'urgent', channel: 'a' }); add({ priority: 'urgent', channel: 'b' }); add({ priority: 'low', channel: 'c' });
      add({ priority: 'high', status: 'closed', closedH: 1, channel: 'd' }); add({ priority: 'high', channel: '' });
      add({ guild: 'guildB', priority: 'urgent', channel: 'e' });
      add({ createdH: 24 * 90, priority: 'high', channel: 'ancient' });
      expect(db.getTicketMetrics('guildA').openByPriority).toEqual({ low: 1, normal: 0, high: 1, urgent: 2 });
    });
  });
});
