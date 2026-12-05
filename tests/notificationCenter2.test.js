const express = require('express');
const ejs = require('ejs');
const path = require('path');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('notification prefs (قاعدة بيانات)', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  function seed() {
    db.addNotification('gA', null, 'i', null, 'info');
    db.addNotification('gA', null, 's', null, 'success');
    db.addNotification('gA', null, 'w', null, 'warning');
    db.addNotification('gA', 'u1', 'e', null, 'error');
    db.addNotification('gB', null, 'otherGuild', null, 'error');
  }

  test('الافتراضي all بلا كتم؛ الحفظ يُحدّث ولا يكرر الصف', () => {
    expect(db.getNotificationPrefs('u1', 'gA')).toMatchObject({ min_level: 'all', muted: false });
    db.setNotificationPrefs('u1', 'gA', { minLevel: 'warning', muteMinutes: 0 });
    db.setNotificationPrefs('u1', 'gA', { minLevel: 'error', muteMinutes: 0 });
    expect(db.getNotificationPrefs('u1', 'gA').min_level).toBe('error');
    expect(db.db.prepare('SELECT COUNT(*) c FROM notification_prefs').get().c).toBe(1);
  });
  test('التفضيل معزول لكل سيرفر ولكل مستخدم', () => {
    db.setNotificationPrefs('u1', 'gA', { minLevel: 'error', muteMinutes: 60 });
    expect(db.getNotificationPrefs('u1', 'gB')).toMatchObject({ min_level: 'all', muted: false });
    expect(db.getNotificationPrefs('u2', 'gA')).toMatchObject({ min_level: 'all', muted: false });
  });
  test('الكتم ينتهي بالوقت (UTC) وإلغاؤه بـ 0', () => {
    const now = Date.now();
    db.setNotificationPrefs('u1', 'gA', { minLevel: 'all', muteMinutes: 60 }, now);
    expect(db.getNotificationPrefs('u1', 'gA', now + 59 * 60000).muted).toBe(true);
    expect(db.getNotificationPrefs('u1', 'gA', now + 61 * 60000).muted).toBe(false);
    db.setNotificationPrefs('u1', 'gA', { minLevel: 'all', muteMinutes: 0 });
    expect(db.getNotificationPrefs('u1', 'gA').muted).toBe(false);
  });
  test('قيم غير صالحة تُرفض ولا تُخزَّن', () => {
    expect(() => db.setNotificationPrefs('u1', 'gA', { minLevel: 'x', muteMinutes: 0 })).toThrow();
    expect(() => db.setNotificationPrefs('u1', 'gA', { minLevel: 'all', muteMinutes: -1 })).toThrow();
    expect(() => db.setNotificationPrefs('u1', 'gA', { minLevel: 'all', muteMinutes: 999999 })).toThrow();
    expect(db.db.prepare('SELECT COUNT(*) c FROM notification_prefs').get().c).toBe(0);
  });
  test('minLevel يصفّي القائمة والعدّاد معاً', () => {
    seed();
    expect(db.getNotifications('u1', 'gA', 30).map(n => n.title).sort()).toEqual(['e', 'i', 's', 'w']);
    expect(db.getNotifications('u1', 'gA', 30, { minLevel: 'warning' }).map(n => n.title).sort()).toEqual(['e', 'w']);
    expect(db.getNotifications('u1', 'gA', 30, { minLevel: 'error' }).map(n => n.title)).toEqual(['e']);
    expect(db.getUnreadNotificationCount('u1', 'gA')).toBe(4);
    expect(db.getUnreadNotificationCount('u1', 'gA', { minLevel: 'warning' })).toBe(2);
    expect(db.getUnreadNotificationCount('u1', 'gA', { minLevel: 'error' })).toBe(1);
  });
  test('تصفية المستوى والمقروء والترقيم، دون تسريب سيرفر آخر', () => {
    seed();
    expect(db.getNotifications('u1', 'gA', 30, { level: 'warning' }).map(n => n.title)).toEqual(['w']);
    db.markNotificationsRead('u1', 'gA');
    expect(db.getNotifications('u1', 'gA', 30, { unreadOnly: true })).toHaveLength(0);
    expect(db.getNotifications('u2', 'gA', 30, { unreadOnly: true })).toHaveLength(3); // العامة غير مقروءة عند u2
    const all = db.getNotifications('u1', 'gA', 30);
    const page = db.getNotifications('u1', 'gA', 2, { beforeId: all[0].id });
    expect(page.map(n => n.id)).toEqual([all[1].id, all[2].id]);
    expect(all.every(n => n.guild_id === 'gA')).toBe(true);
  });
});

describe('/notifications (HTTP حقيقي)', () => {
  let db, tmpPath, server, base;
  const sess = { s: null };
  beforeAll(async () => {
    ({ db, tmpPath } = freshTestDb());
    const app = express();
    app.use(express.urlencoded({ extended: true }));
    app.use((req, res, next) => {
      sess.s = sess.s || { user: { id: 'u1', username: 'x' }, csrfToken: 'tok' };
      req.session = sess.s; req.guildId = 'gA'; res.locals.t = k => k;
      res.render = (view, locals) => res.json({ view, ...locals });
      next();
    });
    app.use('/', require('../dashboard/routes/notifications'));
    await new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  });
  afterAll(async () => { server.closeAllConnections?.(); await new Promise(r => server.close(r)); cleanupTestDb(tmpPath); });
  beforeEach(() => { sess.s = null; db.db.prepare('DELETE FROM notifications').run(); db.db.prepare('DELETE FROM notification_prefs').run(); });
  const post = (p, body) => fetch(base + p, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });

  test('POST prefs يحفظ لسيرفر الجلسة فقط؛ بلا CSRF يُرفض', async () => {
    const bad = await post('/notifications/prefs', { min_level: 'error', mute_minutes: '0' });
    expect(bad.status).toBe(403);
    expect(db.getNotificationPrefs('u1', 'gA').min_level).toBe('all');
    await post('/notifications/prefs', { _csrf: 'tok', min_level: 'error', mute_minutes: '60' });
    expect(db.getNotificationPrefs('u1', 'gA')).toMatchObject({ min_level: 'error', muted: true });
    expect(db.getNotificationPrefs('u1', 'gB').min_level).toBe('all');
  });
  test('قيم غير صالحة: لا تُحفظ', async () => {
    await post('/notifications/prefs', { _csrf: 'tok', min_level: 'zzz', mute_minutes: '0' });
    await post('/notifications/prefs', { _csrf: 'tok', min_level: 'all', mute_minutes: '12345' });
    expect(db.db.prepare('SELECT COUNT(*) c FROM notification_prefs').get().c).toBe(0);
  });
  test('GET يطبّق التفضيل والفلاتر والترقيم', async () => {
    for (let i = 0; i < 30; i++) db.addNotification('gA', null, 'n' + i, null, 'info');
    db.addNotification('gA', null, 'warnme', null, 'warning');
    const p1 = await (await fetch(base + '/notifications')).json();
    expect(p1.items).toHaveLength(25);
    expect(p1.nextBefore).toBe(p1.items[24].id);
    const p2 = await (await fetch(base + '/notifications?before=' + p1.nextBefore)).json();
    expect(p2.items).toHaveLength(6);
    expect(p2.nextBefore).toBeNull();
    const w = await (await fetch(base + '/notifications?level=warning')).json();
    expect(w.items.map(i => i.title)).toEqual(['warnme']);
    await post('/notifications/prefs', { _csrf: 'tok', min_level: 'warning', mute_minutes: '0' });
    const f = await (await fetch(base + '/notifications')).json();
    expect(f.items.map(i => i.title)).toEqual(['warnme']);
    expect(f.unread).toBe(1);
    const junk = await (await fetch(base + '/notifications?level=%27%3Bdrop&before=abc')).json();
    expect(junk.level).toBe('');
  });
});

describe('notifications.ejs (EJS حقيقي، 3 لغات)', () => {
  test.each(['en', 'ar', 'fr'])('يُرندر %s بلا مفتاح ناقص ويهرّب النص', (lang) => {
    const dict = require(`../dashboard/locales/${lang}.json`);
    const missing = [];
    const t = k => { if (!(k in dict)) missing.push(k); return dict[k] ?? k; };
    const src = require('fs').readFileSync(path.join(__dirname, '../dashboard/views/notifications.ejs'), 'utf8').replace(/<%- include\([^)]*\) %>/g, '');
    const html = ejs.render(src, {
      t, csrfToken: 'tok',
      items: [{ id: 1, level: 'warning', title: '<img src=x onerror=alert(1)>', body: '<script>1</script>', created_at: 'now', is_read: 0 }],
      prefs: { min_level: 'warning', muted: true }, level: '', unreadOnly: false, levels: ['info', 'success', 'warning', 'error'], muteChoices: [0, 60, 480, 1440, 10080], nextBefore: 5, unread: 1,
    });
    expect(missing).toEqual([]);
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>1</script>');
    expect(html).toContain('&lt;img');
  });
});
