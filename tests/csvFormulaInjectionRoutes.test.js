const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

const EVIL = '=HYPERLINK("http://evil.example/x","click")';

describe('CSV formula injection — المسارات الحقيقية', () => {
  let db, tmpPath, app;
  afterEach(async () => { if (app) await app.close(); cleanupTestDb(tmpPath); app = null; });

  test('/admin/audit-log/export.csv: سبب نقاط خبيث لا يبدأ خلية بـ =', async () => {
    ({ db, tmpPath } = freshTestDb());
    db.addPoints('user1', 'guildA', -5, EVIL, 'mod1');
    app = await startTestApp(require('../dashboard/routes/admin/audit-log'), { db, setFlash: jest.fn() }, { guildId: 'guildA' });

    const res = await fetch(`${app.baseUrl}/admin/audit-log/export.csv`);
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).toContain("'=HYPERLINK");
    expect(text).not.toMatch(/(^|,|\n)"?=HYPERLINK/);
    // الرقم السالب يبقى رقماً حقيقياً لا نصاً معطّلاً
    expect(text).toMatch(/,-5,/);
    expect(text).not.toContain("'-5");
  });

  test('/admin/audit-log/export-events.csv: تفاصيل حدث تبدأ بـ @ أو = تتعطّل', async () => {
    ({ db, tmpPath } = freshTestDb());
    db.logServerEvent('guildA', 'member_join', '=cmd|calc', '@user', { description: EVIL });
    app = await startTestApp(require('../dashboard/routes/admin/audit-log'), { db, setFlash: jest.fn() }, { guildId: 'guildA' });

    const text = await (await fetch(`${app.baseUrl}/admin/audit-log/export-events.csv`)).text();
    expect(text).toContain("'=cmd|calc");
    expect(text).toContain("'@user");
    expect(text).not.toMatch(/(^|\n|,)"?[=@]/);
  });
});
