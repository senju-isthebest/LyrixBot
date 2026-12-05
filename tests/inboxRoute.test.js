const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('لوحة التحكم /admin/inbox — مسارات حقيقية', () => {
  let db, tmpPath, app, setFlash;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    setFlash = jest.fn();
    const route = require('../dashboard/routes/admin/inbox');
    app = await startTestApp(route, { db, setFlash }, { guildId: 'guildA' });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('POST /:id/read يعلّم عنصراً كمقروء فعلياً', async () => {
    db.queueDashboardNotification('guildA', 'x', 'عنوان', null, 'info');
    const item = db.getInboxItems('guildA')[0];

    const res = await fetch(`${app.baseUrl}/admin/inbox/${item.id}/read`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({}),
    });
    expect(res.status).toBe(302);
    expect(db.getInboxItems('guildA', { unreadOnly: true })).toHaveLength(0);
  });

  test('لا يقدر يعلّم عنصر سيرفر آخر كمقروء', async () => {
    db.queueDashboardNotification('guildOther', 'x', 'عنوان', null, 'info');
    const item = db.getInboxItems('guildOther')[0];

    await fetch(`${app.baseUrl}/admin/inbox/${item.id}/read`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({}),
    });
    expect(db.getInboxItems('guildOther', { unreadOnly: true })).toHaveLength(1); // ما تأثر
  });

  test('POST /mark-all-read يعلّم كل عناصر هذا السيرفر فقط', async () => {
    db.queueDashboardNotification('guildA', 'x', 't1', null, 'info');
    db.queueDashboardNotification('guildA', 'x', 't2', null, 'info');
    db.queueDashboardNotification('guildOther', 'x', 't3', null, 'info');

    const res = await fetch(`${app.baseUrl}/admin/inbox/mark-all-read`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({}),
    });
    expect(res.status).toBe(302);
    expect(db.getInboxItems('guildA', { unreadOnly: true })).toHaveLength(0);
    expect(db.getInboxItems('guildOther', { unreadOnly: true })).toHaveLength(1);
    expect(setFlash).toHaveBeenCalledWith(expect.anything(), 'success', expect.stringContaining('2'));
  });
});
