const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');
const { BACKUP_TABLES, ID_BOUND_TABLES } = require('../dashboard/routes/admin/_backup-tables');

const ROLE = '10000000000000001';
const CH = '20000000000000002';

describe('backup: automation_rules + apply_types', () => {
  let db, tmpPath, app, flash;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    flash = jest.fn();
    app = await startTestApp(require('../dashboard/routes/admin/backup'), { db, setFlash: flash }, { guildId: 'guildA' });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });

  const imp = (backup) => fetch(`${app.baseUrl}/admin/backup/import`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ backup_json: JSON.stringify(backup) }) });
  const exp = async () => (await fetch(`${app.baseUrl}/admin/backup/export.json`)).json();
  const rule = (o = {}) => ({ name: 'welcome', trigger_type: 'member_join', trigger_config: '{}', actions: JSON.stringify([{ type: 'add_role', roleId: ROLE }]), cooldown_seconds: 0, active: 1, ...o });
  const atype = (o = {}) => ({ type_key: 'staff', label: 'Staff', button_label: 'Apply', modal_title: 'Staff', review_channel_id: CH, role_ids: JSON.stringify([ROLE]), active: 1, ...o });

  test('الجدولان ضمن BACKUP_TABLES ومستثنيان من الاستنساخ بين السيرفرات', () => {
    expect(BACKUP_TABLES).toEqual(expect.arrayContaining(['automation_rules', 'apply_types']));
    expect(ID_BOUND_TABLES).toEqual(['automation_rules', 'apply_types', 'apply_questions']);
  });

  test('تصدير ثم استرجاع (دورة كاملة) على سيرفر آخر يعيد القواعد والأنواع للسيرفر الهدف فقط', async () => {
    db.createAutomationRule('guildA', { name: 'welcome', trigger_type: 'member_join', trigger_config: {}, actions: [{ type: 'add_role', roleId: ROLE }], cooldown_seconds: 0 }, 'x');
    db.createAutomationRule('guildB', { name: 'secretB', trigger_type: 'member_join', trigger_config: {}, actions: [{ type: 'add_role', roleId: ROLE }], cooldown_seconds: 0 }, 'x');
    db.createGuildApplyType('guildA', { type_key: 'staff', label: 'Staff', button_label: 'Apply', modal_title: 'Staff', review_channel_id: CH, role_ids: [ROLE] }, 'x');
    const out = await exp();
    expect(out.tables.automation_rules.map(r => r.name)).toEqual(['welcome']); // لا تسريب لـ guildB
    expect(out.tables.apply_types.map(r => r.type_key)).toEqual(['staff']);

    // نحذف ثم نسترجع
    db.db.prepare("DELETE FROM automation_rules WHERE guild_id='guildA'").run();
    db.db.prepare("DELETE FROM apply_types WHERE guild_id='guildA'").run();
    await imp(out);
    expect(db.getAutomationRules('guildA').map(r => r.name)).toEqual(['welcome']);
    expect(db.getGuildApplyTypeRows('guildA').map(r => r.type_key)).toEqual(['staff']);
    expect(db.getAutomationRules('guildB')).toHaveLength(1);
  });

  test('استرجاع مرتين لا يكرر (تحديث بدل إضافة)', async () => {
    const b = { tables: { automation_rules: [rule()], apply_types: [atype()] } };
    await imp(b); await imp(b);
    expect(db.countAutomationRules('guildA')).toBe(1);
    expect(db.countGuildApplyTypes('guildA')).toBe(1);
  });

  test('صفوف فاسدة تُتجاهل: نوع/رتبة/قناة/نص غير صالح، مفتاح نوع خبيث', async () => {
    await imp({ tables: {
      automation_rules: [rule({ trigger_type: 'nope' }), rule({ name: 'badrole', actions: JSON.stringify([{ type: 'add_role', roleId: 'abc' }]) }), rule({ name: 'badjson', actions: '{{' }), rule({ name: 'noact', actions: '[]' })],
      apply_types: [atype({ type_key: 'Bad Key!' }), atype({ type_key: 'ok1', review_channel_id: 'zzz' }), atype({ type_key: 'ok2', role_ids: JSON.stringify(['x']) }), atype({ type_key: 'ok3', label: 'x'.repeat(41) })],
    } });
    expect(db.countAutomationRules('guildA')).toBe(0);
    expect(db.countGuildApplyTypes('guildA')).toBe(0);
  });

  test('صف فاسد لا يُسقط الباقي: الصالح بعده يُسترجع والفاسد يُحسب متجاهَلاً', async () => {
    await imp({ tables: { automation_rules: [rule({ name: 'bad', trigger_type: 'nope' }), rule({ name: 'good' })], apply_types: [atype({ type_key: 'Bad Key!' }), atype({ type_key: 'good1' })] } });
    expect(db.getAutomationRules('guildA').map(r => r.name)).toEqual(['good']);
    expect(db.getGuildApplyTypeRows('guildA').map(r => r.type_key)).toEqual(['good1']);
    expect(flash.mock.calls[0][1]).toBe('success');
  });

  test('guild_id وid داخل الملف لا يؤثران: القاعدة تُنشأ لـ guildA ولا تلمس صف guildB', async () => {
    const idB = db.createAutomationRule('guildB', { name: 'welcome', trigger_type: 'member_join', trigger_config: {}, actions: [{ type: 'add_role', roleId: ROLE }], cooldown_seconds: 0 }, 'x');
    await imp({ tables: { automation_rules: [rule({ id: idB, guild_id: 'guildB', name: 'welcome', cooldown_seconds: 999 })] } });
    expect(db.getAutomationRule('guildB', idB).cooldown_seconds).toBe(0);
    expect(db.getAutomationRules('guildA')).toHaveLength(1);
  });

  test('سقف القواعد الفعّالة 25: الزائد يُسترجع معطّلاً، وسقف أنواع التقديم 10', async () => {
    const rules = Array.from({ length: 30 }, (_, i) => rule({ name: `r${i}` }));
    const types = Array.from({ length: 12 }, (_, i) => atype({ type_key: `t${i}x` }));
    await imp({ tables: { automation_rules: rules, apply_types: types } });
    expect(db.countAutomationRules('guildA')).toBe(30);
    expect(db.countAutomationRules('guildA', true)).toBe(25);
    expect(db.countGuildApplyTypes('guildA')).toBe(10);
  });

  test('لا يُستعاد run_count ولا حالة التبريد من الملف', async () => {
    await imp({ tables: { automation_rules: [rule({ run_count: 9999, last_run_at: '2020-01-01' })] } });
    const r = db.getAutomationRules('guildA')[0];
    expect(r.run_count).toBe(0);
    expect(r.last_run_at).toBeNull();
  });
});

describe('clone-settings لا ينسخ الجداول المرتبطة بمعرّفات', () => {
  test('الفلتر مطبّق فعلاً بالمصدر', () => {
    const src = require('fs').readFileSync(require.resolve('../dashboard/routes/admin/clone-settings'), 'utf8');
    expect(src).toMatch(/!ID_BOUND_TABLES\.includes\(t\)/);
  });
});
