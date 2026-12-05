const express = require('express');
const path = require('path');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const R_STAFF = '10000000000000001';
const R_MEDIA = '10000000000000002';
const CH = '20000000000000002';

describe('/staff/applications — صلاحية بحسب رتبة النوع', () => {
  let db, tmpPath, server, base, user, discord, freshOverride;
  const hdr = { 'Content-Type': 'application/x-www-form-urlencoded' };

  beforeEach(async () => {
    freshOverride = undefined;
    ({ db, tmpPath } = freshTestDb());
    discord = { addGuildMemberRole: jest.fn(async () => {}), editChannelMessage: jest.fn(async () => {}), sendDM: jest.fn(async () => {}) };
    jest.doMock('../dashboard/services/discordApi', () => discord);
    jest.doMock('../dashboard/services/rbac', () => ({ TIER: { GUEST: 'guest', MEMBER: 'member', STAFF: 'staff', ADMIN: 'admin' }, resolveUserTier: async () => (freshOverride !== undefined ? freshOverride : { tier: user.tier, member: { roles: user.roles } }), isGuildOwner: async () => false }));
    const staffRouter = require('../dashboard/routes/staff');
    user = { tier: 'member', roles: [] };
    const app = express();
    app.set('view engine', 'ejs');
    app.set('views', path.join(__dirname, '../dashboard/views'));
    const dict = require('../dashboard/locales/en.json');
    app.use((req, res, next) => {
      req.session = { user: { id: 'rev1', username: 'rev' }, csrfToken: 'tok' };
      req.guildId = 'guildA';
      req.userTier = { tier: user.tier, member: { roles: user.roles } };
      Object.assign(res.locals, { t: (k) => dict[k] ?? k, csrfToken: 'tok', lang: 'en', dir: 'ltr', supportedLangs: ['ar', 'en', 'fr'], currentUser: req.session.user, isOwner: false, activeGuildId: 'guildA', dashboardNotice: null, inboxUnreadCount: 0, userTier: req.userTier, flash: null });
      next();
    });
    app.use('/', staffRouter);
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;

    db.createGuildApplyType('guildA', { type_key: 'staff', label: 'Staff', button_label: 'A', modal_title: 'S', review_channel_id: CH, role_ids: [R_STAFF], approver_role_ids: [R_STAFF] }, 'x');
    db.createGuildApplyType('guildA', { type_key: 'media', label: 'Media', button_label: 'A', modal_title: 'M', review_channel_id: CH, role_ids: [R_MEDIA], approver_role_ids: [R_MEDIA] }, 'x');
  });
  afterEach(async () => { jest.dontMock('../dashboard/services/discordApi'); await new Promise((r) => server.close(r)); cleanupTestDb(tmpPath); });

  const apply = (type, uid = 'u1', guild = 'guildA') => db.createApplication(uid, guild, type, JSON.stringify({ q: 'a' }));
  const decide = (id, body) => fetch(`${base}/staff/applications/${id}/decide`, { method: 'POST', redirect: 'manual', headers: hdr, body: new URLSearchParams({ _csrf: 'tok', ...body }) });
  const statusOf = (id) => db.db.prepare('SELECT status FROM applications WHERE id = ?').get(id).status;

  test('عضو بلا رتبة مراجع: 403 للقائمة وللقرار، والطلب يبقى معلّقاً', async () => {
    const id = apply('staff');
    expect((await fetch(`${base}/staff/applications`)).status).toBe(403);
    expect((await decide(id, { decision: 'accept' })).status).toBe(403);
    expect(statusOf(id)).toBe('pending');
  });

  test('مراجع نوع staff يرى طلبات staff فقط ويحسمها؛ لا يحسم نوع media بتمرير id مباشر', async () => {
    user = { tier: 'member', roles: [R_STAFF] };
    const sId = apply('staff'), mId = apply('media', 'u2');
    const page = await (await fetch(`${base}/staff/applications`)).text();
    expect(page).toContain(`#${sId}`);
    expect(page).not.toContain(`#${mId}`);
    expect((await decide(mId, { decision: 'accept' })).status).toBe(403);
    expect(statusOf(mId)).toBe('pending');
    expect(discord.addGuildMemberRole).not.toHaveBeenCalled();
    expect((await decide(sId, { decision: 'accept' })).status).toBe(302);
    expect(statusOf(sId)).toBe('accepted');
    expect(discord.addGuildMemberRole).toHaveBeenCalledWith('guildA', 'u1', R_STAFF);
  });

  test('قرار مزدوج متزامن: واحد فقط ينجح ورتبة واحدة تُمنح', async () => {
    user = { tier: 'member', roles: [R_STAFF] };
    const id = apply('staff');
    await Promise.all([decide(id, { decision: 'accept' }), decide(id, { decision: 'reject' }), decide(id, { decision: 'accept' })]);
    expect(['accepted', 'rejected']).toContain(statusOf(id));
    expect(discord.addGuildMemberRole.mock.calls.length).toBeLessThanOrEqual(1);
  });

  test('عزل السيرفر: طلب سيرفر آخر لا يُحسم حتى لو النوع نفسه ورتبة المراجع صحيحة', async () => {
    user = { tier: 'member', roles: [R_STAFF] };
    db.createGuildApplyType('guildB', { type_key: 'staff', label: 'Staff', button_label: 'A', modal_title: 'S', review_channel_id: CH, role_ids: [R_STAFF], approver_role_ids: [R_STAFF] }, 'x');
    const bId = apply('staff', 'u9', 'guildB');
    await decide(bId, { decision: 'accept' });
    expect(statusOf(bId)).toBe('pending');
    expect(discord.addGuildMemberRole).not.toHaveBeenCalled();
  });

  test('الأدمن يرى كل الأنواع؛ قرار غير صالح يُرفض', async () => {
    user = { tier: 'admin', roles: [] };
    const id = apply('media');
    expect(await (await fetch(`${base}/staff/applications`)).text()).toContain(`#${id}`);
    await decide(id, { decision: 'banana' });
    expect(statusOf(id)).toBe('pending');
  });

  test('رتبة سُحبت للتو (الكاش لسا قديم): القرار يُرفض لأن الرتب تُجلب طازجة', async () => {
    user = { tier: 'member', roles: [R_STAFF] };          // الكاش القديم يقول إنه مراجع
    const id = apply('staff');
    freshOverride = { tier: 'member', member: { roles: [] } }; // الواقع الآن: سُحبت الرتبة
    expect((await decide(id, { decision: 'accept' })).status).toBe(403);
    expect(statusOf(id)).toBe('pending');
    freshOverride = null;
    expect((await decide(id, { decision: 'accept' })).status).toBe(403);
    expect(statusOf(id)).toBe('pending');
  });

  test('CSRF: بلا توكن ⇒ 403 ولا تغيير', async () => {
    user = { tier: 'member', roles: [R_STAFF] };
    const id = apply('staff');
    const r = await fetch(`${base}/staff/applications/${id}/decide`, { method: 'POST', redirect: 'manual', headers: hdr, body: new URLSearchParams({ decision: 'accept' }) });
    expect(r.status).toBe(403);
    expect(statusOf(id)).toBe('pending');
  });
});
