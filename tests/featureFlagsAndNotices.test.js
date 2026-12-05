const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('utils/database — feature flags (opt-out model)', () => {
  let db, tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('ميزة بلا أي صف بالجدول = مفعّلة افتراضياً', () => {
    expect(db.isFeatureEnabled('guildA', 'birthdays')).toBe(true);
  });

  test('تعطيل ميزة فعلياً يجعل isFeatureEnabled يرجع false', () => {
    db.setFeatureFlag('guildA', 'birthdays', false);
    expect(db.isFeatureEnabled('guildA', 'birthdays')).toBe(false);
  });

  test('إعادة التفعيل يرجعها true بدون أي أثر جانبي', () => {
    db.setFeatureFlag('guildA', 'starboard', false);
    db.setFeatureFlag('guildA', 'starboard', true);
    expect(db.isFeatureEnabled('guildA', 'starboard')).toBe(true);
  });

  test('التعطيل مقتصر على السيرفر المحدد فقط، لا يؤثر بسيرفر آخر', () => {
    db.setFeatureFlag('guildA', 'confessions', false);
    expect(db.isFeatureEnabled('guildA', 'confessions')).toBe(false);
    expect(db.isFeatureEnabled('guildB', 'confessions')).toBe(true);
  });

  test('getAllFeatureFlagStates يرجع فقط المفاتيح المضبوطة صراحة', () => {
    db.setFeatureFlag('guildA', 'rss_relay', false);
    const states = db.getAllFeatureFlagStates('guildA');
    expect(states.get('rss_relay')).toBe(false);
    expect(states.has('starboard')).toBe(false); // ما انضبط صراحة أبداً
  });
});

describe('utils/database — لافتة لوحة التحكم (dashboard_notices)', () => {
  let db, tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('سيرفر بلا لافتة مضبوطة = enabled:0 افتراضياً', () => {
    const notice = db.getDashboardNotice('guildA');
    expect(notice.enabled).toBe(0);
  });

  test('يحفظ ويحمّل اللافتة بشكل صحيح', () => {
    db.setDashboardNotice('guildA', { message: 'صيانة غداً', severity: 'warning', enabled: true });
    const notice = db.getDashboardNotice('guildA');
    expect(notice.message).toBe('صيانة غداً');
    expect(notice.severity).toBe('warning');
    expect(notice.enabled).toBe(1);
  });

  test('درجة أهمية غير معروفة تُستبدل بـ info تلقائياً (دفاع بعمق)', () => {
    db.setDashboardNotice('guildA', { message: 'x', severity: 'not_a_real_severity', enabled: true });
    expect(db.getDashboardNotice('guildA').severity).toBe('info');
  });
});
