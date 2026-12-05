const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('الإشعارات: حالة القراءة لكل مستخدم', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('"تعليم الكل" من أدمن لا يُخفي الإشعار العام عن أدمن آخر', () => {
    db.addNotification('guildA', null, 'عام', 'x', 'info');
    expect(db.getUnreadNotificationCount('adminA', 'guildA')).toBe(1);
    expect(db.getUnreadNotificationCount('adminB', 'guildA')).toBe(1);
    db.markNotificationsRead('adminA', 'guildA');
    expect(db.getUnreadNotificationCount('adminA', 'guildA')).toBe(0);
    expect(db.getUnreadNotificationCount('adminB', 'guildA')).toBe(1);
    expect(db.getNotifications('adminA', 'guildA')[0].is_read).toBe(1);
    expect(db.getNotifications('adminB', 'guildA')[0].is_read).toBe(0);
  });

  test('الشخصية تبقى على is_read ولا تتأثر بغير صاحبها', () => {
    db.addNotification('guildA', 'adminA', 'خاص', null, 'success');
    expect(db.getUnreadNotificationCount('adminB', 'guildA')).toBe(0);
    db.markNotificationsRead('adminB', 'guildA');
    expect(db.getUnreadNotificationCount('adminA', 'guildA')).toBe(1);
    db.markNotificationsRead('adminA', 'guildA');
    expect(db.getUnreadNotificationCount('adminA', 'guildA')).toBe(0);
  });

  test('تعليم القراءة مقيّد بالسيرفر', () => {
    db.addNotification('guildA', null, 'A', null);
    db.addNotification('guildB', null, 'B', null);
    db.markNotificationsRead('adminA', 'guildA');
    expect(db.getUnreadNotificationCount('adminA', 'guildB')).toBe(1);
    expect(db.getNotifications('adminA', 'guildA')).toHaveLength(1);
  });

  test('إشعار عام جديد بعد التعليم يظهر غير مقروء، وتكرار التعليم لا يكسر شيئاً', () => {
    db.addNotification('guildA', null, 'قديم', null);
    db.markNotificationsRead('adminA', 'guildA');
    db.markNotificationsRead('adminA', 'guildA');
    db.addNotification('guildA', null, 'جديد', null);
    expect(db.getUnreadNotificationCount('adminA', 'guildA')).toBe(1);
  });

  test('الصفوف العامة القديمة المعلّمة is_read=1 (قبل التحديث) تبقى مقروءة للجميع', () => {
    const id = db.addNotification('guildA', null, 'قديم', null);
    db.db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(id);
    expect(db.getUnreadNotificationCount('adminZ', 'guildA')).toBe(0);
    expect(db.getNotifications('adminZ', 'guildA')[0].is_read).toBe(1);
  });

  test('تطبيع المستوى: warn→warning، قيم غريبة→info، المعتمدة تبقى', () => {
    for (const [input, out] of [['warn', 'warning'], ['WARNING', 'warning'], ['error', 'error'], ['success', 'success'], ['<script>', 'info'], [undefined, 'info']]) {
      const id = db.addNotification('guildA', null, 't', null, input);
      expect(db.db.prepare('SELECT level FROM notifications WHERE id = ?').get(id).level).toBe(out);
    }
  });

  test('تنبيه SLA يُحفظ بمستوى warning (الذي تلوّنه الواجهة)', () => {
    expect(require('fs').readFileSync(require('path').join(__dirname, '../utils/ticketSla.js'), 'utf8')).not.toMatch(/'warn'\)/);
  });
});
