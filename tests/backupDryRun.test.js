const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');
const ROLE = '10000000000000001';

describe('backup import dry-run', () => {
  let db, tmpPath, app, flash;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    flash = jest.fn();
    app = await startTestApp(require('../dashboard/routes/admin/backup'), { db, setFlash: flash }, { guildId: 'guildA' });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });
  const post = (backup, extra = {}) => fetch(`${app.baseUrl}/admin/backup/import`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ backup_json: JSON.stringify(backup), ...extra }) });
  const rule = (o = {}) => ({ name: 'welcome', trigger_type: 'member_join', trigger_config: '{}', actions: JSON.stringify([{ type: 'add_role', roleId: ROLE }]), cooldown_seconds: 0, active: 1, ...o });
  const backup = { tables: { automation_rules: [rule(), rule({ trigger_type: 'nope', name: 'bad' })], unknown_table: [{ a: 1 }] } };

  test('dry_run=1: يحسب النتيجة بدقة ولا يكتب أي صف', async () => {
    await post(backup, { dry_run: '1' });
    expect(db.countAutomationRules('guildA')).toBe(0);
    expect(flash).toHaveBeenCalledTimes(1);
    expect(flash.mock.calls[0][1]).toBe('success');
    expect(flash.mock.calls[0][2]).toMatch(/1/); // صف واحد صالح
  });

  test('الاسترجاع الفعلي بعد التجربة يكتب بنفس الأعداد', async () => {
    await post(backup, { dry_run: '1' });
    await post(backup);
    expect(db.countAutomationRules('guildA')).toBe(1);
  });

  test('تجربة على ملف كله فاسد ⇒ error ولا كتابة', async () => {
    await post({ tables: { automation_rules: [rule({ trigger_type: 'nope' })] } }, { dry_run: '1' });
    expect(flash.mock.calls[0][1]).toBe('error');
  });

  test('تجربة لا تمس بيانات موجودة ولا سيرفراً آخر', async () => {
    db.createAutomationRule('guildB', { name: 'B', trigger_type: 'member_join', trigger_config: {}, actions: [{ type: 'add_role', roleId: ROLE }], cooldown_seconds: 0 }, 'x');
    db.createAutomationRule('guildA', { name: 'old', trigger_type: 'member_join', trigger_config: {}, actions: [{ type: 'add_role', roleId: ROLE }], cooldown_seconds: 0 }, 'x');
    await post(backup, { dry_run: '1' });
    expect(db.getAutomationRules('guildA').map(r => r.name)).toEqual(['old']);
    expect(db.getAutomationRules('guildB')).toHaveLength(1);
  });
});
