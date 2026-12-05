const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');
const { PRESETS } = require('../utils/raidPresets');

describe('anti-raid presets', () => {
  let db, tmpPath, app;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    app = await startTestApp(require('../dashboard/routes/admin/automod-custom'), { db, setFlash: jest.fn() }, { guildId: 'guildA' });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });
  const post = (preset) => fetch(`${app.baseUrl}/admin/antiraid/preset`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ preset }) });

  test.each(Object.keys(PRESETS))('preset %s يُطبَّق ويفعّل الحماية', async (k) => {
    await post(k);
    const s = db.getAntiRaidSettings('guildA');
    expect(s).toEqual({ enabled: true, ...PRESETS[k] });
  });

  test('يكتب على السيرفر النشط فقط ولا يمس سيرفراً آخر', async () => {
    db.setAntiRaidSettings('guildB', { enabled: false, joinThreshold: 12, windowSeconds: 11, minAccountAgeHours: 5, action: 'lockdown' });
    await post('panic');
    expect(db.getAntiRaidSettings('guildB')).toEqual({ enabled: false, joinThreshold: 12, windowSeconds: 11, minAccountAgeHours: 5, action: 'lockdown' });
  });

  test('مفتاح مجهول/خبيث (مثل __proto__ أو constructor) يُرفض ولا يغيّر شيئاً', async () => {
    const before = db.getAntiRaidSettings('guildA');
    for (const k of ['__proto__', 'constructor', 'hasOwnProperty', 'nope', '']) await post(k);
    expect(db.getAntiRaidSettings('guildA')).toEqual(before);
  });

  test('القيم الجاهزة منطقية: الأشد أقل عتبة وأطول عمر حساب', () => {
    expect(PRESETS.panic.joinThreshold).toBeLessThan(PRESETS.strict.joinThreshold);
    expect(PRESETS.strict.joinThreshold).toBeLessThan(PRESETS.standard.joinThreshold);
    expect(PRESETS.panic.minAccountAgeHours).toBeGreaterThan(PRESETS.strict.minAccountAgeHours);
    for (const p of Object.values(PRESETS)) expect(p.joinThreshold).toBeGreaterThanOrEqual(3);
  });
});
