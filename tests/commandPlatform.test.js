const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');
const { getCommandCatalog } = require('../utils/commandCatalog');

const CH = '30000000000000001';
const RL = '40000000000000001';

describe('commandCatalog', () => {
  test('يكتشف الأوامر الحقيقية بفئاتها (مجلد فرعي = فئة، وإلا general)', () => {
    const cat = getCommandCatalog();
    const by = Object.fromEntries(cat.map(c => [c.name, c.category]));
    expect(by.points).toBeDefined();
    expect(by.ban).toBe('moderation');
    expect(cat.length).toBeGreaterThan(30);
    expect(new Set(cat.map(c => c.name)).size).toBe(cat.length);
  });
});

describe('/admin/commands (HTTP حقيقي)', () => {
  let db, tmpPath, app, discordApi, setFlash;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    setFlash = jest.fn();
    discordApi = { getGuildChannels: jest.fn(async () => [{ id: CH }]), getGuildRoles: jest.fn(async () => [{ id: RL }]) };
    app = await startTestApp(require('../dashboard/routes/admin/overview'), { db, setFlash, discordApi, fs: require('fs'), path: require('path') }, { guildId: 'guildA', views: true });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });
  const json = (p, body) => fetch(app.baseUrl + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const form = (p, body) => fetch(app.baseUrl + p, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const rows = (g = 'guildA') => db.db.prepare('SELECT * FROM command_settings WHERE guild_id = ?').all(g);

  test('اسم أمر غير موجود: 404 ولا صف يُنشأ (toggle/restrict/reset)', async () => {
    expect((await json('/admin/commands/not_a_command/toggle')).status).toBe(404);
    expect((await form('/admin/commands/not_a_command/restrict', { channelIds: '', roleIds: '' })).status).toBe(404);
    expect((await json('/admin/commands/not_a_command/reset')).status).toBe(404);
    expect(rows()).toHaveLength(0);
  });
  test('toggle يعمل لسيرفر الجلسة فقط', async () => {
    expect((await (await json('/admin/commands/points/toggle')).json()).enabled).toBe(false);
    expect(db.getCommandSettings('points', 'guildA').enabled).toBe(0);
    expect(db.getCommandSettings('points', 'guildB').enabled).toBe(1);
  });
  test('bulk: تعطيل/تفعيل/إعادة ضبط بمعاملة واحدة وسيرفر الجلسة فقط', async () => {
    db.setCommandEnabled('ban', 'guildB', false);
    const r = await json('/admin/commands/bulk', { action: 'disable', names: ['points', 'ban'] });
    expect((await r.json()).count).toBe(2);
    expect(db.getCommandSettings('points', 'guildA').enabled).toBe(0);
    expect(db.getCommandSettings('ban', 'guildA').enabled).toBe(0);
    await json('/admin/commands/bulk', { action: 'enable', names: ['points'] });
    expect(db.getCommandSettings('points', 'guildA').enabled).toBe(1);
    db.setCommandCooldown('ban', 'guildA', 99);
    await json('/admin/commands/bulk', { action: 'reset', names: ['ban'] });
    expect(db.getCommandSettings('ban', 'guildA')).toMatchObject({ enabled: 1, cooldown_seconds: 3, allowed_role_ids: [] });
    expect(db.getCommandSettings('ban', 'guildB').enabled).toBe(0); // لم يُمسّ
  });
  test('bulk: اسم مجهول واحد يُسقط الطلب كله (لا تنفيذ جزئي)، وإجراء/قائمة غير صالحة', async () => {
    expect((await json('/admin/commands/bulk', { action: 'disable', names: ['points', 'zzz'] })).status).toBe(400);
    expect((await json('/admin/commands/bulk', { action: 'nuke', names: ['points'] })).status).toBe(400);
    expect((await json('/admin/commands/bulk', { action: 'disable', names: [] })).status).toBe(400);
    expect((await json('/admin/commands/bulk', { action: 'disable', names: Array(201).fill('points') })).status).toBe(200); // مكررات تُدمج لواحد
    expect(rows().filter(r => r.command_name !== 'points')).toHaveLength(0);
  });
  test('restrict صالح يُحفظ مع التبريد؛ معرّف خارج السيرفر/غير صالح/تبريد خاطئ يُرفض بلا تغيير', async () => {
    expect((await form('/admin/commands/points/restrict', { channelIds: CH, roleIds: RL, cooldown: '10' })).status).toBe(200);
    expect(db.getCommandSettings('points', 'guildA')).toMatchObject({ allowed_channel_ids: [CH], allowed_role_ids: [RL], cooldown_seconds: 10 });
    for (const bad of [{ channelIds: '39999999999999999' }, { roleIds: '49999999999999999' }, { channelIds: 'abc' }, { cooldown: '-1' }, { cooldown: '99999' }, { cooldown: 'x' }]) {
      const r = await form('/admin/commands/points/restrict', { channelIds: CH, roleIds: RL, cooldown: '10', ...bad });
      expect(r.status).toBe(400);
    }
    expect(db.getCommandSettings('points', 'guildA')).toMatchObject({ allowed_channel_ids: [CH], cooldown_seconds: 10 });
  });
  test('تعذّر التحقق مع ديسكورد: 503 ولا حفظ', async () => {
    discordApi.getGuildChannels.mockRejectedValue(new Error('down'));
    expect((await form('/admin/commands/points/restrict', { channelIds: CH })).status).toBe(503);
    expect(rows()).toHaveLength(0);
  });
  test('إزالة القيود (فارغ) تعمل بلا حاجة لديسكورد', async () => {
    discordApi.getGuildChannels.mockRejectedValue(new Error('down'));
    expect((await form('/admin/commands/points/restrict', { channelIds: '', roleIds: '', cooldown: '5' })).status).toBe(200);
  });
  test('الصفحة تُرندر بالفئات والبحث وأزرار الجماعي بالثلاث لغات', async () => {
    const html = await (await fetch(app.baseUrl + '/admin/commands')).text();
    expect(html).toContain('id="cmd-search"');
    expect(html).toContain('data-bulk="reset"');
    expect(html).toContain('data-category="moderation"');
    expect(html).not.toMatch(/admin\.commands\./); // لا مفتاح ناقص (t = القاموس الحقيقي)
  });
});
