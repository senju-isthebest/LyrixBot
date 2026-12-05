const express = require('express');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

jest.mock('../dashboard/services/discordApi');

const USER = '123456789012345678';
const REASON = 'أرجو مراجعة الحظر، تعلمت من الخطأ';

function listen(app) {
  return new Promise(r => { const server = app.listen(0, () => r({ server, base: `http://127.0.0.1:${server.address().port}` })); });
}
const post = (base, userId = USER, reason = REASON) =>
  fetch(`${base}/appeal`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ user_id: userId, reason }) });

describe('POST /appeal', () => {
  let db, tmpPath, discordApi, s;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    discordApi = require('../dashboard/services/discordApi');
    const app = express();
    app.use((req, res, next) => {
      req.guildId = 'guildA'; req.lang = 'en';
      res.render = (view, data) => res.send(JSON.stringify({ view, error: data.error, submitted: data.submitted }));
      next();
    });
    app.use('/', require('../dashboard/routes/public'));
    s = await listen(app);
  });
  afterEach(async () => { await new Promise(r => s.server.close(r)); cleanupTestDb(tmpPath); });

  test('معرّف محظور فعلاً => الاستئناف يتسجل', async () => {
    discordApi.getGuildBan.mockResolvedValue({ user: { id: USER } });
    const body = JSON.parse(await (await post(s.base)).text());
    expect(body.submitted).toBe(true);
    expect(db.getPendingBanAppeal('guildA', USER)).toBeTruthy();
    expect(discordApi.getGuildBan).toHaveBeenCalledWith('guildA', USER);
  });

  test('معرّف غير محظور (404 من Discord) => يُرفض ولا يُسجَّل شي', async () => {
    discordApi.getGuildBan.mockRejectedValue(Object.assign(new Error('Unknown Ban'), { statusCode: 404 }));
    const body = JSON.parse(await (await post(s.base)).text());
    expect(body.submitted).toBe(false);
    expect(body.error).toMatch(/not banned/i);
    expect(db.getPendingBanAppeal('guildA', USER)).toBeFalsy();
  });

  test('تعذّر التحقق (403/انقطاع) => fail-open: المحظور الحقيقي ما يُمنع من الاستئناف', async () => {
    discordApi.getGuildBan.mockRejectedValue(Object.assign(new Error('Missing Permissions'), { statusCode: 403 }));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const body = JSON.parse(await (await post(s.base)).text());
    expect(body.submitted).toBe(true);
  });

  test('الحد: بعد 5 محاولات بالساعة من نفس الـ IP => 429 ولا يوصل لـ Discord', async () => {
    discordApi.getGuildBan.mockResolvedValue({});
    for (let i = 0; i < 5; i++) expect((await post(s.base, `12345678901234567${i}`)).status).toBe(200);
    const calls = discordApi.getGuildBan.mock.calls.length;
    const res = await post(s.base, '999999999999999999');
    expect(res.status).toBe(429);
    expect(JSON.parse(await res.text()).error).toMatch(/too many/i);
    expect(discordApi.getGuildBan.mock.calls.length).toBe(calls);
  });
});
