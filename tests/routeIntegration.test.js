const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

function fakeDiscordApi() {
  return {
    sendChannelMessage: jest.fn().mockResolvedValue({ id: 'msg1' }),
    editChannelMessage: jest.fn().mockResolvedValue({ id: 'msg1' }),
    addGuildMemberRole: jest.fn().mockResolvedValue(true),
    sendDM: jest.fn().mockResolvedValue(true),
  };
}

describe('راوت Panel Builder — منع التعديل/الإرسال عبر السيرفرات (أخطر ثغرة بالجولة 1)', () => {
  let db, tmpPath, app;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    const ctx = { db, setFlash: jest.fn(), discordApi: fakeDiscordApi() };
    const panelsRoute = require('../dashboard/routes/admin/panels');
    app = await startTestApp(panelsRoute, ctx, { guildId: 'guildA' });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('POST /admin/panels/:id/update يرفض تعديل لوحة تخص سيرفر ثاني (guildB) بينما الطلب من guildA', async () => {
    const panelId = db.createPanel('guildB', 'لوحة سيرفر ثاني', 'owner_of_b');

    const res = await fetch(`${app.baseUrl}/admin/panels/${panelId}/update`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ title: 'تم الاختراق', description: 'محتوى مزروع', channel_id: 'attacker_channel' }),
    });

    expect(res.status).toBe(302);
    const panel = db.getPanel(panelId);
    expect(panel.title).not.toBe('تم الاختراق');
    expect(panel.channel_id).not.toBe('attacker_channel');
  });

  test('POST /admin/panels/:id/update ينجح فعلياً لو اللوحة تخص guildA (نفس السيرفر النشط)', async () => {
    const panelId = db.createPanel('guildA', 'لوحتي', 'owner1');

    await fetch(`${app.baseUrl}/admin/panels/${panelId}/update`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ title: 'عنوان جديد', description: 'وصف', channel_id: 'chan1' }),
    });

    const panel = db.getPanel(panelId);
    expect(panel.title).toBe('عنوان جديد');
    expect(panel.channel_id).toBe('chan1');
  });

  test('POST /admin/panels/:id/buttons/add يرفض إضافة زر (مثلاً منح رتبة) للوحة تخص سيرفر ثاني', async () => {
    const panelId = db.createPanel('guildB', 'لوحة سيرفر ثاني', 'owner_of_b');

    await fetch(`${app.baseUrl}/admin/panels/${panelId}/buttons/add`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ label: 'اضغط هنا', action_type: 'add_role', action_value: 'admin_role_id' }),
    });

    expect(db.getPanelButtons(panelId)).toHaveLength(0);
  });

  test('POST /admin/panels/:id/send يرفض الإرسال الفعلي (discordApi) للوحة تخص سيرفر ثاني', async () => {
    const panelId = db.createPanel('guildB', 'لوحة سيرفر ثاني', 'owner_of_b');
    db.updatePanel(panelId, { channel_id: 'some_channel' });
    const discordApi = fakeDiscordApi();
    const ctx = { db, setFlash: jest.fn(), discordApi };
    const panelsRoute = require('../dashboard/routes/admin/panels');
    const app2 = await startTestApp(panelsRoute, ctx, { guildId: 'guildA' });

    await fetch(`${app2.baseUrl}/admin/panels/${panelId}/send`, { method: 'POST', redirect: 'manual' });

    expect(discordApi.sendChannelMessage).not.toHaveBeenCalled();
    await app2.close();
  });
});

describe('راوت مراجعة التقديمات — منع القبول/الرفض عبر السيرفرات', () => {
  let db, tmpPath, app, discordApi;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    discordApi = fakeDiscordApi();
    const { Types } = require('../utils/applyConfig');
    const ctx = { db, setFlash: jest.fn(), discordApi, broadcast: jest.fn(), Types };
    const applicationsRoute = require('../dashboard/routes/admin/applications');
    app = await startTestApp(applicationsRoute, ctx, { guildId: 'guildA', session: { user: { id: 'admin1', username: 'tester' } } });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('POST /admin/applications/:id/decide يرفض حسم طلب يخص سيرفر ثاني — بلا منح رتبة وبلا تغيير حالة', async () => {
    const appId = db.createApplication('applicant1', 'guildB', 'edara', { question1: 'answer' });

    const res = await fetch(`${app.baseUrl}/admin/applications/${appId}/decide`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ decision: 'accept' }),
    });

    expect(res.status).toBe(302);
    expect(db.getApplicationById(appId, 'guildB').status).toBe('pending'); // ما انحسم
    expect(discordApi.addGuildMemberRole).not.toHaveBeenCalled(); // ما مُنحت أي رتبة
  });

  test('POST /admin/applications/:id/decide ينجح فعلياً لو الطلب يخص guildA', async () => {
    const appId = db.createApplication('applicant1', 'guildA', 'edara', { question1: 'answer' });

    await fetch(`${app.baseUrl}/admin/applications/${appId}/decide`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ decision: 'accept' }),
    });

    expect(db.getApplicationById(appId, 'guildA').status).toBe('accepted');
  });
});

describe('راوت استرجاع النسخة الاحتياطية — لا يثق بـ guild_id المكتوب بالملف المرفوع', () => {
  let db, tmpPath, app;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    const ctx = { db, setFlash: jest.fn() };
    const backupRoute = require('../dashboard/routes/admin/backup');
    app = await startTestApp(backupRoute, ctx, { guildId: 'guildA' });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('POST /admin/backup/import يفرض guild_id الحالي (guildA) بغض النظر عن أي قيمة موجودة بالملف', async () => {
    const backupJson = JSON.stringify({
      tables: {
        config_overrides: [{ guild_id: 'guildB', key: 'ALLOWED_ADMIN_ROLE_IDS', value: '["123456789012345678"]' }],
      },
    });

    await fetch(`${app.baseUrl}/admin/backup/import`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ backup_json: backupJson }),
    });

    const overrideForA = db.db.prepare("SELECT * FROM config_overrides WHERE guild_id = ? AND key = ?").get('guildA', 'ALLOWED_ADMIN_ROLE_IDS');
    const overrideForB = db.db.prepare("SELECT * FROM config_overrides WHERE guild_id = ? AND key = ?").get('guildB', 'ALLOWED_ADMIN_ROLE_IDS');
    expect(overrideForA).toBeDefined();
    expect(overrideForB).toBeUndefined();
  });

  test('POST /admin/backup/import يرفض أسماء أعمدة خبيثة بالملف المرفوع بدل حقنها بنص SQL مباشرة', async () => {
    const backupJson = JSON.stringify({
      tables: {
        config_overrides: [{
          guild_id: 'guildA',
          key: 'TICKET_CLAIM_POINTS',
          value: '5',
          '1); DROP TABLE config_overrides; --': 'malicious payload',
        }],
      },
    });

    const res = await fetch(`${app.baseUrl}/admin/backup/import`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ backup_json: backupJson }),
    });

    expect(res.status).toBe(302); // ما يكسر الطلب بالكامل
    const tableStillExists = db.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='config_overrides'").get();
    expect(tableStillExists).toBeDefined();
    const savedRow = db.db.prepare("SELECT * FROM config_overrides WHERE guild_id = ? AND key = ?").get('guildA', 'TICKET_CLAIM_POINTS');
    expect(savedRow).toBeDefined();
    expect(savedRow.value).toBe('5');
  });
});

describe('راوت مراجعة التقديمات — رتب القبول وصرامة القرار', () => {
  let db, tmpPath, app, discordApi, cfg;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    cfg = require('../utils/configResolver');
    discordApi = fakeDiscordApi();
    const { Types } = require('../utils/applyConfig');
    Types.edara.RoleId = ['900000000000000003', '900000000000000004'];
    const ctx = { db, setFlash: jest.fn(), discordApi, broadcast: jest.fn(), Types };
    app = await startTestApp(require('../dashboard/routes/admin/applications'), ctx, { guildId: 'guildA', session: { user: { id: 'admin1', username: 'tester' } } });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });
  const post = (path, body) => fetch(`${app.baseUrl}${path}`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });

  test('القبول يمنح كل رتبة على حدة (معرّف رتبة مفرد لكل استدعاء، لا مصفوفة)', async () => {
    const id = db.createApplication('applicant1', 'guildA', 'edara', { question1: 'a' });
    await post(`/admin/applications/${id}/decide`, { decision: 'accept' });
    const calls = discordApi.addGuildMemberRole.mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(1);
    for (const [guild, user, roleId] of calls) {
      expect(guild).toBe('guildA'); expect(user).toBe('applicant1');
      expect(typeof roleId).toBe('string'); expect(roleId).toMatch(/^\d+$/);
    }
  });

  test('رتب السيرفر المخصّصة (APPLY_APPROVED_ROLE_IDS) هي المستخدمة بدل الثابتة', async () => {
    cfg.setConfig('guildA', 'APPLY_APPROVED_ROLE_IDS', ['111111111111111111', '222222222222222222']);
    const id = db.createApplication('applicant1', 'guildA', 'edara', { question1: 'a' });
    await post(`/admin/applications/${id}/decide`, { decision: 'accept' });
    expect(discordApi.addGuildMemberRole.mock.calls.map(c => c[2])).toEqual(['111111111111111111', '222222222222222222']);
  });

  test('فشل رتبة واحدة لا يمنع الباقي، والقرار يبقى محسوماً', async () => {
    cfg.setConfig('guildA', 'APPLY_APPROVED_ROLE_IDS', ['111111111111111111', '222222222222222222']);
    discordApi.addGuildMemberRole.mockRejectedValueOnce(new Error('Unknown Role'));
    const id = db.createApplication('applicant1', 'guildA', 'edara', { question1: 'a' });
    await post(`/admin/applications/${id}/decide`, { decision: 'accept' });
    expect(discordApi.addGuildMemberRole).toHaveBeenCalledTimes(2);
    expect(db.getApplicationById(id, 'guildA').status).toBe('accepted');
  });

  test('الرفض لا يمنح رتباً', async () => {
    const id = db.createApplication('applicant1', 'guildA', 'edara', { question1: 'a' });
    await post(`/admin/applications/${id}/decide`, { decision: 'reject', reason: 'x' });
    expect(discordApi.addGuildMemberRole).not.toHaveBeenCalled();
    expect(db.getApplicationById(id, 'guildA').status).toBe('rejected');
  });

  test('قرار غير صالح/ناقص: لا يُحسم الطلب (كان يُرفض بصمت)', async () => {
    const id = db.createApplication('applicant1', 'guildA', 'edara', { question1: 'a' });
    await post(`/admin/applications/${id}/decide`, { decision: 'banana' });
    await post(`/admin/applications/${id}/decide`, {});
    expect(db.getApplicationById(id, 'guildA').status).toBe('pending');
  });

  test('نوع طلب غير معروف بالإعداد: لا انهيار (302) والقرار يُحسم', async () => {
    const id = db.createApplication('applicant1', 'guildA', 'removed_type', { question1: 'a' });
    const res = await post(`/admin/applications/${id}/decide`, { decision: 'reject' });
    expect(res.status).toBe(302);
    expect(db.getApplicationById(id, 'guildA').status).toBe('rejected');
  });

  test('القائمة السوداء: معرّف غير رقمي مرفوض، والسبب يُقصّ 300، والصالح يُضاف لهذا السيرفر فقط', async () => {
    await post('/admin/applications/blacklist', { userId: "x'; DROP TABLE applications;--" });
    expect(db.getBlacklist('guildA')).toHaveLength(0);
    await post('/admin/applications/blacklist', { userId: '123456789012345678', reason: 'r'.repeat(1000) });
    expect(db.getBlacklist('guildA')).toHaveLength(1);
    expect(db.getBlacklist('guildA')[0].reason).toHaveLength(300);
    expect(db.getBlacklist('guildB')).toHaveLength(0);
  });
});
