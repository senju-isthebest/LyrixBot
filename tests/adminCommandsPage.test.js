const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('GET /admin/commands', () => {
  let db, tmpPath, app;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    const route = require('../dashboard/routes/admin/overview');
    app = await startTestApp(route, { db, setFlash: jest.fn(), fs: require('fs'), path: require('path') }, { guildId: 'guildA', views: true });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });

  test('يرجع 200 ويعرض أوامر البوت الحقيقية من مجلد commands', async () => {
    const res = await fetch(`${app.baseUrl}/admin/commands`);
    const html = await res.text();
    expect(res.status).toBe(200);
    for (const name of ['points', 'ticket', 'ban', 'giveaway']) expect(html).toContain(name);
  });

  const stateOf = (html, name) => {
    const m = html.match(new RegExp(`<button class="btn small (success|danger)" onclick="toggleCmd\\('${name}'`));
    return m ? m[1] : null;
  };

  test('عزل السيرفرات: تعطيل أمر لسيرفر B لا يظهر معطّلاً لسيرفر A، ويظهر لسيرفر B نفسه', async () => {
    db.setCommandEnabled('points', 'guildB', false);
    const res = await fetch(`${app.baseUrl}/admin/commands`);
    expect(res.status).toBe(200);
    expect(stateOf(await res.text(), 'points')).toBe('success');

    db.setCommandEnabled('points', 'guildA', false);
    expect(stateOf(await (await fetch(`${app.baseUrl}/admin/commands`)).text(), 'points')).toBe('danger');
  });
});
