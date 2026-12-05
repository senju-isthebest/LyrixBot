const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('استرجاع نسخة احتياطية: config_overrides تمرّ على نفس محقق system-config', () => {
  let db, tmpPath, app;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    app = await startTestApp(require('../dashboard/routes/admin/backup'), { db, setFlash: jest.fn() }, { guildId: 'guildA' });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });

  const importRows = rows => fetch(`${app.baseUrl}/admin/backup/import`, {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ backup_json: JSON.stringify({ tables: { config_overrides: rows } }) }),
  });
  const stored = k => db.db.prepare("SELECT value FROM config_overrides WHERE guild_id='guildA' AND key=?").get(k);
  const row = (key, value) => ({ guild_id: 'guildA', key, value });

  test('قيم غير صالحة تُرفض ولا تُكتب (حد أدنى، عدد صحيح، نوع خاطئ، JSON تالف)', async () => {
    await importRows([
      row('DATA_RETENTION_DAYS', '0.001'),
      row('GLOBAL_RATE_LIMIT_MAX', '-5'),
      row('GLOBAL_RATE_LIMIT_ENABLED', '"yes"'),
      row('TICKET_CLAIM_POINTS', 'not json'),
      row('ALLOWED_ADMIN_ROLE_IDS', '["not_a_snowflake"]'),
    ]);
    for (const k of ['DATA_RETENTION_DAYS', 'GLOBAL_RATE_LIMIT_MAX', 'GLOBAL_RATE_LIMIT_ENABLED', 'TICKET_CLAIM_POINTS', 'ALLOWED_ADMIN_ROLE_IDS']) {
      expect(stored(k)).toBeUndefined();
    }
  });

  test('مفتاح خارج المانيفست يُتجاهل', async () => {
    await importRows([row('NOT_A_REAL_MANIFEST_KEY', '"junk"')]);
    expect(stored('NOT_A_REAL_MANIFEST_KEY')).toBeUndefined();
  });

  test('قيم صالحة تُسترجع، بما فيها قوائم رتب snowflake لنفس السيرفر، وguild_id يُفرض', async () => {
    await importRows([
      { guild_id: 'guildB', key: 'TICKET_CLAIM_POINTS', value: '9' },
      row('ALLOWED_ADMIN_ROLE_IDS', '["123456789012345678"]'),
    ]);
    expect(JSON.parse(stored('TICKET_CLAIM_POINTS').value)).toBe(9);
    expect(JSON.parse(stored('ALLOWED_ADMIN_ROLE_IDS').value)).toEqual(['123456789012345678']);
    expect(db.db.prepare("SELECT 1 FROM config_overrides WHERE guild_id='guildB'").get()).toBeUndefined();
  });
});
