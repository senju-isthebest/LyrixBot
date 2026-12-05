const fs = require('fs'); const path = require('path');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('أرشفة الإشعارات', () => {
  let db, tmpPath, raw;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); raw = db.db; });
  afterEach(() => cleanupTestDb(tmpPath));
  const add = (guild, user, read, ageDays, title = 't') => {
    const id = db.addNotification(guild, user, title, 'b', 'info');
    raw.prepare(`UPDATE notifications SET is_read = ?, created_at = datetime('now','localtime', ?) WHERE id = ?`).run(read, `-${ageDays} days`, id);
    return id;
  };
  const live = (id) => raw.prepare('SELECT 1 x FROM notifications WHERE id = ?').get(id);
  const arch = (id) => raw.prepare('SELECT * FROM notifications_archive WHERE id = ?').get(id);

  test('القديمة العامة والشخصية المقروءة تُنقل؛ الحديثة والشخصية غير المقروءة تبقى', () => {
    const oldGlobal = add('gA', null, 0, 200);
    const oldReadPersonal = add('gA', 'u1', 1, 200);
    const oldUnreadPersonal = add('gA', 'u1', 0, 200);
    const recent = add('gA', null, 1, 10);
    const edge = add('gA', null, 0, 179);
    expect(db.archiveOldNotifications()).toBe(2);
    expect(live(oldGlobal)).toBeUndefined(); expect(arch(oldGlobal)).toBeTruthy();
    expect(live(oldReadPersonal)).toBeUndefined(); expect(arch(oldReadPersonal).user_id).toBe('u1');
    for (const id of [oldUnreadPersonal, recent, edge]) { expect(live(id)).toBeTruthy(); expect(arch(id)).toBeUndefined(); }
  });

  test('لا فقدان: المحتوى والسيرفر محفوظان، وحالة القراءة تنتقل مع الإشعار', () => {
    const id = add('gB', null, 0, 300, 'مهم');
    raw.prepare('INSERT INTO notification_reads (notification_id, user_id) VALUES (?, ?)').run(id, 'u9');
    db.archiveOldNotifications();
    expect(arch(id)).toMatchObject({ guild_id: 'gB', title: 'مهم' });
    expect(raw.prepare('SELECT COUNT(*) c FROM notification_reads WHERE notification_id = ?').get(id).c).toBe(0);
    expect(raw.prepare('SELECT user_id FROM notification_reads_archive WHERE notification_id = ?').get(id).user_id).toBe('u9');
  });

  test('إعادة التشغيل آمنة (idempotent) ولا تكرر ولا تفقد', () => {
    add('gA', null, 0, 400);
    expect(db.archiveOldNotifications()).toBe(1);
    expect(db.archiveOldNotifications()).toBe(0);
    expect(raw.prepare('SELECT COUNT(*) c FROM notifications_archive').get().c).toBe(1);
  });

  test('الدفعات: أكثر من حجم الدفعة تُؤرشف كلها عبر عدة دفعات', () => {
    for (let i = 0; i < 25; i++) add('gA', null, 0, 250);
    expect(db.archiveOldNotifications(180, 10, 20)).toBe(25);
    expect(raw.prepare('SELECT COUNT(*) c FROM notifications').get().c).toBe(0);
    expect(raw.prepare('SELECT COUNT(*) c FROM notifications_archive').get().c).toBe(25);
  });

  test('الأرشفة لا تؤثر على قراءة إشعارات الحديثة لكل سيرفر (عزل)', () => {
    add('gA', null, 0, 300); const keep = add('gB', null, 0, 5);
    db.archiveOldNotifications();
    expect(db.getNotifications('u', 'gB').map(n => n.id)).toEqual([keep]);
    expect(db.getNotifications('u', 'gA')).toHaveLength(0);
  });

  test('المهمة مسجّلة في ready.js', () => {
    const src = fs.readFileSync(path.join(__dirname, '../events/ready.js'), 'utf8');
    expect(src).toMatch(/runJob\('NotificationArchive'.*archiveOldNotifications/);
  });
});
