const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('utils/database — صندوق وارد لوحة التحكم (dashboard_inbox)', () => {
  let db, tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('queueDashboardNotification يكتب بصندوق الوارد الدائم أيضاً (لا فقط الطابور المؤقت)', () => {
    db.queueDashboardNotification('guildA', 'shop_sale', 'بيع جديد', 'تفاصيل', 'success');
    const items = db.getInboxItems('guildA');
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('بيع جديد');
    expect(items[0].read).toBe(0);
  });

  test('drainDashboardNotifications يفضّي الطابور المؤقت فقط — صندوق الوارد الدائم يبقى', () => {
    db.queueDashboardNotification('guildA', 'x', 'عنوان', null, 'info');
    const drained = db.drainDashboardNotifications();
    expect(drained).toHaveLength(1);
    expect(db.drainDashboardNotifications()).toHaveLength(0); // الطابور فضي الآن

    expect(db.getInboxItems('guildA')).toHaveLength(1); // لسا بصندوق الوارد
  });

  test('markInboxItemRead يعلّم عنصر واحد كمقروء بأمان (ضمن سيرفره فقط)', () => {
    db.queueDashboardNotification('guildA', 'x', 't1', null, 'info');
    const item = db.getInboxItems('guildA')[0];

    expect(db.markInboxItemRead(item.id, 'guildB')).toBe(false); // سيرفر خطأ
    expect(db.getInboxItems('guildA', { unreadOnly: true })).toHaveLength(1); // ما تغيّر

    expect(db.markInboxItemRead(item.id, 'guildA')).toBe(true);
    expect(db.getInboxItems('guildA', { unreadOnly: true })).toHaveLength(0);
  });

  test('markAllInboxRead يعلّم فقط عناصر هذا السيرفر', () => {
    db.queueDashboardNotification('guildA', 'x', 't1', null, 'info');
    db.queueDashboardNotification('guildA', 'x', 't2', null, 'info');
    db.queueDashboardNotification('guildB', 'x', 't3', null, 'info');

    const changed = db.markAllInboxRead('guildA');
    expect(changed).toBe(2);
    expect(db.getInboxItems('guildA', { unreadOnly: true })).toHaveLength(0);
    expect(db.getInboxItems('guildB', { unreadOnly: true })).toHaveLength(1); // ما تأثر
  });

  test('getPendingActionItems يحسب البنود المعلّقة مباشرة من الجداول الحقيقية، وتختفي فور حسمها', () => {
    db.db.prepare(`INSERT INTO bot_profile_requests (guild_id, ticket_id, field, requested_by, new_value, status) VALUES (?, 1, 'guild_name', 'user1', 'x', 'pending')`).run('guildA');
    let items = db.getPendingActionItems('guildA');
    expect(items.find((i) => i.category === 'branding').count).toBe(1);

    db.db.prepare(`UPDATE bot_profile_requests SET status = 'approved' WHERE guild_id = ?`).run('guildA');
    items = db.getPendingActionItems('guildA');
    expect(items.find((i) => i.category === 'branding')).toBeUndefined(); // اختفى تلقائياً
  });

  test('getInboxUnreadCount يجمع أحداث غير مقروءة + بنود معلّقة معاً', () => {
    db.queueDashboardNotification('guildA', 'x', 't1', null, 'info'); // 1 غير مقروء
    db.db.prepare(`INSERT INTO bot_profile_requests (guild_id, ticket_id, field, requested_by, new_value, status) VALUES (?, 1, 'guild_name', 'user1', 'x', 'pending')`).run('guildA'); // 1 معلّق

    expect(db.getInboxUnreadCount('guildA')).toBe(2);
  });
});
