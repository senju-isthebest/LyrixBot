const os = require('os');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

describe('ترقية مخطط tickets القديم', () => {
  let dbPath, prevPath, mod;
  beforeEach(() => {
    dbPath = path.join(os.tmpdir(), `lyrix-migration-${process.pid}-${Date.now()}.db`);
    prevPath = process.env.DATABASE_PATH;
    const old = new Database(dbPath);
    old.exec(`
      CREATE TABLE tickets (
        id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, user_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open', claimed_by TEXT, created_at TEXT DEFAULT (datetime('now','localtime')),
        closed_at TEXT, closed_by TEXT
      );
      INSERT INTO tickets (guild_id, channel_id, user_id, status, claimed_by, closed_at, closed_by) VALUES
        ('g', 'c1', 'u1', 'closed', 'staff1', datetime('now','localtime'), 'staff1'),   -- مغلقة ومُستلَمة (نقاطها دُفعت)
        ('g', 'c2', 'u2', 'closed', NULL,     datetime('now','localtime'), 'mod'),      -- مغلقة بلا استلام
        ('g', 'c3', 'u3', 'claimed', 'staff1', NULL, NULL),                              -- مُستلَمة ومفتوحة (لم تُغلق بعد)
        ('g', 'c4', 'u4', 'open', NULL, NULL, NULL);
    `);
    old.close();
    process.env.DATABASE_PATH = dbPath;
    jest.resetModules();
    mod = require('../utils/database');
  });
  afterEach(() => {
    try { mod.db.close(); } catch { /* مغلقة */ }
    process.env.DATABASE_PATH = prevPath;
    for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) { try { fs.unlinkSync(f); } catch { /* غير موجود */ } }
  });

  const rows = () => mod.db.prepare('SELECT channel_id c, priority, reopen_count r, claim_points_awarded p, first_response_at f, reopened_at ro FROM tickets ORDER BY id').all();

  test('تُضاف الأعمدة الجديدة وتأخذ الصفوف القديمة القيم الافتراضية الصحيحة', () => {
    const cols = mod.db.prepare('PRAGMA table_info(tickets)').all().map(c => c.name);
    for (const c of ['priority', 'first_response_at', 'reopened_at', 'reopen_count', 'claim_points_awarded', 'last_activity_at', 'inactivity_warned_at', 'department_id']) expect(cols).toContain(c);
    for (const r of rows()) expect(r).toMatchObject({ priority: 'normal', r: 0, f: null, ro: null });
    expect(mod.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'idx_tickets_channel'").get()).toBeTruthy();
  });

  test('المغلقة المُستلَمة قبل الترقية تُعلَّم "مُنحت"؛ غيرها لا', () => {
    expect(rows().map(r => [r.c, r.p])).toEqual([['c1', 1], ['c2', 0], ['c3', 0], ['c4', 0]]);
  });

  test('إعادة فتح تذكرة قديمة مدفوعة ثم إغلاقها: لا صرف ثانٍ', () => {
    const id = mod.db.prepare("SELECT id FROM tickets WHERE channel_id = 'c1'").get().id;
    expect(mod.reopenTicketClaim(id, 'g', 3, 7)).not.toBeNull();
    expect(mod.claimTicketPointsAward(id)).toBe(false);
  });

  test('تذكرة مُستلَمة ومفتوحة وقت الترقية ما زالت تستحق منح نقاطها عند إغلاقها لاحقاً', () => {
    const id = mod.db.prepare("SELECT id FROM tickets WHERE channel_id = 'c3'").get().id;
    expect(mod.claimTicketPointsAward(id)).toBe(true);
  });

  test('التعليم لمرة واحدة فقط: تذكرة تُغلق بعد الترقية وبدون صرف (flag=0) لا تُعلَّم عند إعادة تشغيل لاحقة', () => {
    mod.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, status, claimed_by, closed_at, closed_by) VALUES ('g', 'late', 'u9', 'closed', 'staff1', datetime('now','localtime'), 'staff1')").run();
    expect(mod.db.prepare("SELECT claim_points_awarded p FROM tickets WHERE channel_id = 'late'").get().p).toBe(0);
    mod.db.close();
    jest.resetModules();
    mod = require('../utils/database'); // إعادة تشغيل: لا يجوز أن يعيد التعليم
    expect(mod.db.prepare("SELECT claim_points_awarded p FROM tickets WHERE channel_id = 'late'").get().p).toBe(0);
  });

  test('الفتح الثاني idempotent: لا تغيير بالبيانات ولا بالأعلام', () => {
    const before = JSON.stringify(rows());
    mod.db.close();
    jest.resetModules();
    mod = require('../utils/database');
    expect(JSON.stringify(rows())).toBe(before);
  });
});
