const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('لوحة التحكم /admin/custom-commands — مسارات حقيقية', () => {
  let db, tmpPath, app, setFlash;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    setFlash = jest.fn();
    const route = require('../dashboard/routes/admin/custom-commands');
    app = await startTestApp(route, { db, setFlash }, { guildId: 'guildA' });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('POST /create ينشئ أمراً نصياً فعلياً', async () => {
    const res = await fetch(`${app.baseUrl}/admin/custom-commands/create`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ trigger_word: 'welcome', response_type: 'text', response_text: 'أهلاً {user}', enabled: 'on' }),
    });
    expect(res.status).toBe(302);
    const cmds = db.getCustomCommands('guildA');
    expect(cmds).toHaveLength(1);
    expect(cmds[0].trigger_word).toBe('welcome');
  });

  test('اسم محجوز (warn) يُرفض برسالة واضحة، بلا إضافة فعلية', async () => {
    const res = await fetch(`${app.baseUrl}/admin/custom-commands/create`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ trigger_word: 'warn', response_type: 'text', response_text: 'x' }),
    });
    expect(res.status).toBe(302);
    expect(setFlash).toHaveBeenCalledWith(expect.anything(), 'error', expect.stringContaining('flash.commands.reserved'));
    expect(db.getCustomCommands('guildA')).toHaveLength(0);
  });

  test('اسم بحروف/رموز غير صالحة (مسافة، عربي) يُرفض', async () => {
    const res = await fetch(`${app.baseUrl}/admin/custom-commands/create`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ trigger_word: 'قوانين السيرفر', response_type: 'text', response_text: 'x' }),
    });
    expect(setFlash).toHaveBeenCalledWith(expect.anything(), 'error', expect.any(String));
    expect(db.getCustomCommands('guildA')).toHaveLength(0);
  });

  test('نوع embed بلا عنوان ولا وصف يُرفض', async () => {
    await fetch(`${app.baseUrl}/admin/custom-commands/create`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ trigger_word: 'test', response_type: 'embed' }),
    });
    expect(setFlash).toHaveBeenCalledWith(expect.anything(), 'error', expect.any(String));
    expect(db.getCustomCommands('guildA')).toHaveLength(0);
  });

  test('trigger مكرر بنفس السيرفر يُرفض برسالة واضحة', async () => {
    db.createCustomCommand('guildA', { trigger_word: 'faq', response_text: 'x', enabled: true });
    const res = await fetch(`${app.baseUrl}/admin/custom-commands/create`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ trigger_word: 'faq', response_type: 'text', response_text: 'y' }),
    });
    expect(setFlash).toHaveBeenCalledWith(expect.anything(), 'error', expect.stringContaining('flash.commands.duplicate'));
    expect(db.getCustomCommands('guildA')).toHaveLength(1);
  });

  test('قنوات/رتب مفصولة بفاصلة تُخزَّن كمصفوفة صحيحة', async () => {
    await fetch(`${app.baseUrl}/admin/custom-commands/create`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        trigger_word: 'vip', response_type: 'text', response_text: 'x',
        allowed_channel_ids: ' 111 , 222 ', allowed_role_ids: '333',
      }),
    });
    const cmd = db.getCustomCommands('guildA')[0];
    expect(cmd.allowed_channel_ids).toEqual(['111', '222']);
    expect(cmd.allowed_role_ids).toEqual(['333']);
  });

  test('تعديل/حذف أمر بسيرفر آخر يفشل بأمان', async () => {
    const otherGuildId = db.createCustomCommand('guildOther', { trigger_word: 'x', response_text: 'y', enabled: true });

    await fetch(`${app.baseUrl}/admin/custom-commands/${otherGuildId}/update`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ trigger_word: 'hacked', response_type: 'text', response_text: 'z' }),
    });
    expect(db.getCustomCommand(otherGuildId, 'guildOther').trigger_word).toBe('x');

    await fetch(`${app.baseUrl}/admin/custom-commands/${otherGuildId}/delete`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({}),
    });
    expect(db.getCustomCommand(otherGuildId, 'guildOther')).toBeTruthy();
  });
});
