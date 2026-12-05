const express = require('express');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const H = 3600 * 1000;
function mkClient(guilds) { return { guilds: { cache: new Map(guilds.map(g => [g.id, g])) } }; }
function mkGuild(id, members, ownerId = 'owner') {
  return { id, name: 'Guild <b>', ownerId, members: { fetch: jest.fn(async (uid) => { if (!members[uid]) throw new Error('x'); return members[uid]; }) } };
}
function mkMember(id, { admin = false } = {}) {
  return { id, permissions: { has: () => admin }, roles: { cache: { has: () => false } }, send: jest.fn(async () => {}) };
}

describe('notification DM digest', () => {
  let db, tmpPath, D;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); D = require('../utils/notificationDigest'); });
  afterEach(() => cleanupTestDb(tmpPath));
  const sub = (uid = 'u1', gid = 'gA', extra = {}) => db.setNotificationPrefs(uid, gid, { minLevel: 'all', muteMinutes: 0, dmDigest: 'daily', ...extra });

  test('الافتراضي off، والحفظ يتحقق من القيمة، وغيابها لا يغيّرها', () => {
    expect(db.getNotificationPrefs('u1', 'gA').dm_digest).toBe('off');
    sub();
    expect(db.getNotificationPrefs('u1', 'gA').dm_digest).toBe('daily');
    db.setNotificationPrefs('u1', 'gA', { minLevel: 'error', muteMinutes: 0 }); // بلا dmDigest
    expect(db.getNotificationPrefs('u1', 'gA')).toMatchObject({ min_level: 'error', dm_digest: 'daily' });
    expect(() => db.setNotificationPrefs('u1', 'gA', { minLevel: 'all', muteMinutes: 0, dmDigest: 'hourly' })).toThrow();
    db.setNotificationPrefs('u1', 'gA', { minLevel: 'all', muteMinutes: 0, dmDigest: 'off' });
    expect(db.getNotificationPrefs('u1', 'gA').dm_digest).toBe('off');
  });

  test('يرسل ملخصاً بغير المقروء لإداري مشترك، مرة واحدة كل 23 ساعة', async () => {
    sub(); db.addNotification('gA', null, 'Disk <full>', 'body', 'error'); db.addNotification('gA', 'u1', 'mine', null, 'info');
    const m = mkMember('u1', { admin: true });
    const c = mkClient([mkGuild('gA', { u1: m })]);
    const now = Date.now();
    expect(await D.runNotificationDigests(c, now)).toMatchObject({ sent: 1 });
    expect(m.send).toHaveBeenCalledTimes(1);
    const p = m.send.mock.calls[0][0];
    expect(p.content).toContain('Disk <full>');
    expect(p.content).toContain('mine');
    expect(p.allowedMentions).toEqual({ parse: [] });
    expect(await D.runNotificationDigests(c, now + H)).toMatchObject({ sent: 0 });
    expect(await D.runNotificationDigests(c, now + 24 * H)).toMatchObject({ sent: 1 });
  });

  test('غير مشترك، أو فقد صلاحيته الإدارية، أو غادر → لا إرسال', async () => {
    db.addNotification('gA', null, 'secret', null, 'error');
    const nonAdmin = mkMember('u2'); const adminOff = mkMember('u3', { admin: true });
    sub('u2'); // مشترك لكنه ليس إدارياً
    const c = mkClient([mkGuild('gA', { u2: nonAdmin, u3: adminOff })]);
    sub('u4'); // غادر السيرفر
    expect(await D.runNotificationDigests(c)).toMatchObject({ sent: 0 });
    expect(nonAdmin.send).not.toHaveBeenCalled();
    expect(adminOff.send).not.toHaveBeenCalled(); // غير مشترك أصلاً
  });

  test('عزل: لا إشعارات سيرفر آخر في الملخص', async () => {
    sub(); db.addNotification('gB', null, 'OTHER-GUILD', null, 'error'); db.addNotification('gA', null, 'mine', null, 'info');
    const m = mkMember('u1', { admin: true });
    await D.runNotificationDigests(mkClient([mkGuild('gA', { u1: m })]));
    expect(m.send.mock.calls[0][0].content).not.toContain('OTHER-GUILD');
  });

  test('يحترم الكتم والحد الأدنى للمستوى ولا يرسل بلا غير مقروء', async () => {
    const m = mkMember('u1', { admin: true }); const c = mkClient([mkGuild('gA', { u1: m })]);
    sub(); // لا إشعارات
    expect(await D.runNotificationDigests(c)).toMatchObject({ sent: 0 });
    db.addNotification('gA', null, 'info only', null, 'info');
    sub('u1', 'gA', { minLevel: 'error' });
    expect(await D.runNotificationDigests(c, Date.now() + 48 * H)).toMatchObject({ sent: 0 });
    sub('u1', 'gA', { minLevel: 'all', muteMinutes: 10080 });
    expect(await D.runNotificationDigests(c, Date.now() + 96 * H)).toMatchObject({ sent: 0 });
    expect(m.send).not.toHaveBeenCalled();
  });

  test('فشل DM لا يرمي ولا يُعاد كل ساعة (at-most-once)', async () => {
    sub(); db.addNotification('gA', null, 'x', null, 'error');
    const m = mkMember('u1', { admin: true }); m.send = jest.fn(async () => { throw new Error('Cannot send'); });
    const c = mkClient([mkGuild('gA', { u1: m })]); const now = Date.now();
    expect(await D.runNotificationDigests(c, now)).toMatchObject({ failed: 1 });
    await D.runNotificationDigests(c, now + H);
    expect(m.send).toHaveBeenCalledTimes(1);
  });

  test('حجز ذرّي: تشغيلان متزامنان يرسلان ملخصاً واحداً', async () => {
    sub(); db.addNotification('gA', null, 'x', null, 'error');
    const m = mkMember('u1', { admin: true }); const c = mkClient([mkGuild('gA', { u1: m })]); const now = Date.now();
    await Promise.all([D.runNotificationDigests(c, now), D.runNotificationDigests(c, now)]);
    expect(m.send).toHaveBeenCalledTimes(1);
  });

  test('سيرفر غير متاح بالكاش: لا حجز (تُعاد المحاولة)', async () => {
    sub(); db.addNotification('gA', null, 'x', null, 'error');
    await D.runNotificationDigests(mkClient([]));
    const m = mkMember('u1', { admin: true });
    expect(await D.runNotificationDigests(mkClient([mkGuild('gA', { u1: m })]))).toMatchObject({ sent: 1 });
  });

  test('الوظيفة مسجّلة بـ ready.js', () => {
    expect(require('fs').readFileSync(require('path').join(__dirname, '../events/ready.js'), 'utf8')).toMatch(/runJob\('NotificationDigest'/);
  });
});

describe('notification DM digest — HTTP', () => {
  let db, tmpPath;
  let server, base;
  beforeAll(async () => {
    ({ db, tmpPath } = freshTestDb());
    const app = express(); app.use(express.urlencoded({ extended: true }));
    app.use((req, res, next) => { req.session = { user: { id: 'u1', username: 'x' }, csrfToken: 'tok' }; req.guildId = 'gA'; res.locals.t = k => k; res.render = (v, l) => res.json(l); next(); });
    app.use('/', require('../dashboard/routes/notifications'));
    await new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  });
  afterAll(async () => { server.closeAllConnections?.(); await new Promise(r => server.close(r)); cleanupTestDb(tmpPath); });
  const post = (body) => fetch(base + '/notifications/prefs', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });
  test('POST يحفظ dm_digest لسيرفر الجلسة ويرفض القيم الغريبة', async () => {
    await post({ _csrf: 'tok', min_level: 'all', mute_minutes: '0', dm_digest: 'daily' });
    expect(db.getNotificationPrefs('u1', 'gA').dm_digest).toBe('daily');
    expect(db.getNotificationPrefs('u1', 'gB').dm_digest).toBe('off');
    await post({ _csrf: 'tok', min_level: 'all', mute_minutes: '0', dm_digest: 'every-second' });
    expect(db.getNotificationPrefs('u1', 'gA').dm_digest).toBe('daily');
  });
});
