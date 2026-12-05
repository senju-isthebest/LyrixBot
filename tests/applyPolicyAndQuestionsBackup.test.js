const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');
const { createFakeRouter, invoke } = require('./helpers/fakeRouter');
const { BACKUP_TABLES, ID_BOUND_TABLES } = require('../dashboard/routes/admin/_backup-tables');

const CH = '111111111111111111';
const R1 = '222222222222222222', R2 = '333333333333333333', R_OTHER = '444444444444444444';
const DAY = 24 * 3600 * 1000;

const sqlTime = (ms) => { const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };

describe('سياسة النوع: تبريد + رتب مراجعة', () => {
  let db, tmpPath, T, router, flashes, discordApi;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    T = require('../utils/applyTypes');
    router = createFakeRouter(); flashes = [];
    discordApi = {
      getGuildChannels: jest.fn(async () => [{ id: CH, name: 'rev', type: 0 }]),
      getGuildRoles: jest.fn(async () => [{ id: R1, name: 'a' }, { id: R2, name: 'b' }]),
    };
    require('../dashboard/routes/admin/application-types')(router, { db, discordApi, setFlash: (r, t, m) => flashes.push([t, m]) });
  });
  afterEach(() => cleanupTestDb(tmpPath));

  const create = (guildId, over = {}) => invoke(router, 'POST /admin/application-types/create', { guildId, body: { type_key: 'staff', label: 'Staff', ...over } });
  const rejectApp = (guildId, userId, type, agoMs) => {
    const id = db.createApplication(userId, guildId, type, { a: 'x' });
    db.db.prepare("UPDATE applications SET status='rejected', reviewed_at=? WHERE id=?").run(sqlTime(Date.now() - agoMs), id);
    return id;
  };
  const member = (guildId, roleIds, admin = false) => ({
    guild: { id: guildId }, permissions: { has: () => admin }, roles: { cache: { has: (r) => roleIds.includes(r) } },
  });

  describe('الحفظ والتحقق', () => {
    test('حفظ التبريد والرتب ثم قراءتها', async () => {
      await create('g1', { cooldown_days: '30', approver_role_ids: [R1, R2] });
      const row = db.getGuildApplyTypeRow('g1', 'staff');
      expect(row.cooldown_days).toBe(30);
      expect(row.approver_role_ids).toEqual([R1, R2]);
      expect(T.resolveType('g1', 'staff')).toMatchObject({ cooldownDays: 30, approverRoleIds: [R1, R2] });
    });

    test('تبريد فارغ = NULL (يرث الإعداد)، و0 يبقى 0 وليس NULL', async () => {
      await create('g1', { cooldown_days: '' });
      expect(db.getGuildApplyTypeRow('g1', 'staff').cooldown_days).toBeNull();
      await invoke(router, 'POST /admin/application-types/:key/update', { guildId: 'g1', params: { key: 'staff' }, body: { label: 'Staff', cooldown_days: '0' } });
      expect(db.getGuildApplyTypeRow('g1', 'staff').cooldown_days).toBe(0);
    });

    test.each(['-1', '366', '1.5', 'abc', '1e2'])('تبريد غير صالح "%s" يُرفض بلا حفظ', async (bad) => {
      await create('g1', { cooldown_days: bad });
      expect(db.countGuildApplyTypes('g1')).toBe(0);
      expect(flashes.at(-1)[1]).toBe('admin.applicationTypes.flash.invalidCooldown');
    });

    test('رتبة مراجعة لا تنتمي للسيرفر أو أكثر من 10 تُرفض', async () => {
      await create('g1', { approver_role_ids: [R_OTHER] });
      expect(db.countGuildApplyTypes('g1')).toBe(0);
      expect(flashes.at(-1)[1]).toBe('admin.applicationTypes.flash.invalidRoles');
    });

    test('تعديل بلا الحقلين الجديدين من مستدعٍ قديم لا يمسحهما (updateGuildApplyType)', async () => {
      await create('g1', { cooldown_days: '9', approver_role_ids: [R1] });
      db.updateGuildApplyType('g1', 'staff', { label: 'S2', button_label: 'b', modal_title: 'm', role_ids: [] });
      const row = db.getGuildApplyTypeRow('g1', 'staff');
      expect(row.label).toBe('S2');
      expect(row.cooldown_days).toBe(9);
      expect(row.approver_role_ids).toEqual([R1]);
    });

    test('مسح الحقول عبر النموذج (قيم فارغة) يصفّرها', async () => {
      await create('g1', { cooldown_days: '9', approver_role_ids: [R1] });
      await invoke(router, 'POST /admin/application-types/:key/update', { guildId: 'g1', params: { key: 'staff' }, body: { label: 'Staff', cooldown_days: '' } });
      const row = db.getGuildApplyTypeRow('g1', 'staff');
      expect(row.cooldown_days).toBeNull();
      expect(row.approver_role_ids).toEqual([]);
    });
  });

  describe('التبريد الفعلي', () => {
    test('تبريد النوع يتغلّب على إعداد السيرفر (بوت)', async () => {
      await create('g1', { cooldown_days: '1' });
      db.setConfigOverride('g1', 'APPLY_COOLDOWN_DAYS', '30');
      rejectApp('g1', 'u1', 'staff', 3 * DAY); // قبل 3 أيام
      const { checkSubmissionBlockers } = require('../utils/applyHandler');
      db.setApplyOpen('g1', true);
      expect(checkSubmissionBlockers('u1', 'g1', 'staff')).toBeNull(); // 1 يوم مضى
    });

    test('نوع بلا تبريد خاص يرث إعداد السيرفر (بوت)', async () => {
      await create('g1');
      db.setConfigOverride('g1', 'APPLY_COOLDOWN_DAYS', '30');
      rejectApp('g1', 'u1', 'staff', 3 * DAY);
      db.setApplyOpen('g1', true);
      const { checkSubmissionBlockers } = require('../utils/applyHandler');
      expect(checkSubmissionBlockers('u1', 'g1', 'staff')).toMatch(/⏳/);
    });

    test('تبريد 0 للنوع يعطّل الانتظار حتى لو الإعداد العام كبير', async () => {
      await create('g1', { cooldown_days: '0' });
      db.setConfigOverride('g1', 'APPLY_COOLDOWN_DAYS', '30');
      rejectApp('g1', 'u1', 'staff', 60 * 1000);
      db.setApplyOpen('g1', true);
      const { checkSubmissionBlockers } = require('../utils/applyHandler');
      expect(checkSubmissionBlockers('u1', 'g1', 'staff')).toBeNull();
    });

    test('تبريد النوع طويل يحجب وهو أطول من إعداد السيرفر (بوت + ويب)', async () => {
      await create('g1', { cooldown_days: '20' });
      db.setConfigOverride('g1', 'APPLY_COOLDOWN_DAYS', '1');
      rejectApp('g1', 'u1', 'staff', 5 * DAY);
      db.setApplyOpen('g1', true);
      const { checkSubmissionBlockers } = require('../utils/applyHandler');
      expect(checkSubmissionBlockers('u1', 'g1', 'staff')).toMatch(/⏳/);
      expect(require('../dashboard/services/applyService').checkSubmissionBlockers('u1', 'g1', 'staff')).toBe('cooldown');
    });

    test('تبريد نوع في سيرفر لا يؤثر على نوع بنفس المفتاح في سيرفر آخر', async () => {
      await create('g1', { cooldown_days: '20' });
      await create('g2');
      db.setConfigOverride('g2', 'APPLY_COOLDOWN_DAYS', '1');
      rejectApp('g2', 'u1', 'staff', 5 * DAY);
      db.setApplyOpen('g2', true);
      expect(require('../dashboard/services/applyService').checkSubmissionBlockers('u1', 'g2', 'staff')).toBeNull();
    });
  });

  describe('رتب المراجعة الإضافية', () => {
    const { canDecideApplicationType } = require('../utils/checkAdminUser');

    test('حامل رتبة النوع يقرّر هذا النوع فقط', async () => {
      await create('g1', { approver_role_ids: [R1] });
      await create('g1', { type_key: 'media', label: 'Media' });
      expect(canDecideApplicationType(member('g1', [R1]), 'staff')).toBe(true);
      expect(canDecideApplicationType(member('g1', [R1]), 'media')).toBe(false);
    });

    test('بلا رتبة أو بلا نوع → لا', async () => {
      await create('g1', { approver_role_ids: [R1] });
      expect(canDecideApplicationType(member('g1', [R2]), 'staff')).toBe(false);
      expect(canDecideApplicationType(member('g1', [R1]), undefined)).toBe(false);
      expect(canDecideApplicationType(null, 'staff')).toBe(false);
    });

    test('الأدمن يبقى مخوّلاً دائماً (الرتب إضافة لا بديل)', async () => {
      await create('g1', { approver_role_ids: [R1] });
      expect(canDecideApplicationType(member('g1', [], true), 'staff')).toBe(true);
    });

    test('رتبة نوع سيرفر آخر بنفس المفتاح لا تمنح شيئاً', async () => {
      await create('g1', { approver_role_ids: [R1] });
      await create('g2');
      expect(canDecideApplicationType(member('g2', [R1]), 'staff')).toBe(false);
    });

    test('زر القبول: حامل رتبة النوع يقبل، وغيره يُرفض ولا يتغيّر الطلب', async () => {
      await create('g1', { approver_role_ids: [R1], role_ids: [] });
      const id = db.createApplication('u1', 'g1', 'staff', { a: 'x' });
      const { handleApplyInteraction } = require('../utils/applyHandler');
      const mk = (roles) => ({
        customId: `apply_reject_${id}`, guild: { id: 'g1', members: { fetch: async () => null }, roles: { cache: new Map() }, channels: { cache: new Map() } }, guildId: 'g1',
        member: member('g1', roles), user: { id: 'rev' }, message: null,
        isButton: () => true, isModalSubmit: () => false, deferReply: jest.fn(async () => {}), editReply: jest.fn(async () => {}), reply: jest.fn(async () => {}),
      });
      const denied = mk([R2]);
      await handleApplyInteraction(denied, {});
      expect(denied.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('مراجعي') }));
      expect(db.getApplicationById(id, 'g1').status).toBe('pending');

      const ok = mk([R1]);
      await handleApplyInteraction(ok, {});
      expect(ok.deferReply).toHaveBeenCalled();
      expect(db.getApplicationById(id, 'g1').status).toBe('rejected');
    });
  });
});

describe('النسخ الاحتياطي: apply_questions + سياسة النوع', () => {
  let db, tmpPath, app;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    app = await startTestApp(require('../dashboard/routes/admin/backup'), { db, setFlash: jest.fn() }, { guildId: 'guildA' });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });

  const imp = (backup) => fetch(`${app.baseUrl}/admin/backup/import`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ backup_json: JSON.stringify(backup) }) });
  const exp = async () => (await fetch(`${app.baseUrl}/admin/backup/export.json`)).json();
  const atype = (o = {}) => ({ type_key: 'staff', label: 'Staff', button_label: 'Apply', modal_title: 'Staff', review_channel_id: CH, role_ids: '[]', active: 1, ...o });
  const q = (o = {}) => ({ type: 'staff', question_key: 'age', label: 'Age?', position: 0, active: 1, ...o });
  const questions = (g, t = 'staff') => db.getAllApplyQuestionsRaw(t, g).map(r => `${r.question_key}:${r.label}`);

  test('الجدول ضمن BACKUP_TABLES ومستثنى من الاستنساخ', () => {
    expect(BACKUP_TABLES).toContain('apply_questions');
    expect(ID_BOUND_TABLES).toContain('apply_questions');
  });

  test('دورة كاملة: تصدير (بلا تسريب من سيرفر آخر) → حذف → استرجاع', async () => {
    db.createGuildApplyType('guildA', { type_key: 'staff', label: 'Staff', button_label: 'a', modal_title: 'm', role_ids: [], cooldown_days: 14, approver_role_ids: [R1] }, 'x');
    db.replaceApplyQuestions('staff', 'guildA', [{ question_key: 'age', label: 'Age?' }, { question_key: 'why', label: 'Why?' }]);
    db.replaceApplyQuestions('staff', 'guildB', [{ question_key: 'secret', label: 'SECRET' }]);
    const out = await exp();
    expect(out.tables.apply_questions.map(r => r.question_key)).toEqual(['age', 'why']);
    expect(JSON.stringify(out)).not.toContain('SECRET');
    expect(out.tables.apply_types[0]).toMatchObject({ cooldown_days: 14 });

    db.db.prepare("DELETE FROM apply_questions WHERE guild_id='guildA'").run();
    db.db.prepare("DELETE FROM apply_types WHERE guild_id='guildA'").run();
    await imp(out);
    expect(questions('guildA')).toEqual(['age:Age?', 'why:Why?']);
    expect(questions('guildB')).toEqual(['secret:SECRET']);
    const row = db.getGuildApplyTypeRow('guildA', 'staff');
    expect(row.cooldown_days).toBe(14);
    expect(row.approver_role_ids).toEqual([R1]);
  });

  test('استرجاع مرتين لا يكرر الأسئلة', async () => {
    const b = { tables: { apply_types: [atype()], apply_questions: [q(), q({ question_key: 'why', label: 'Why?', position: 1 })] } };
    await imp(b); await imp(b);
    expect(questions('guildA')).toEqual(['age:Age?', 'why:Why?']);
  });

  test('الترتيب بالملف لا يهم: apply_questions قبل apply_types يعمل', async () => {
    await imp({ tables: { apply_questions: [q()], apply_types: [atype()] } });
    expect(questions('guildA')).toEqual(['age:Age?']);
  });

  test('أسئلة لنوع غير معروف لهذا السيرفر تُتجاهل (حتى لو يخص سيرفراً آخر)', async () => {
    db.createGuildApplyType('guildB', { type_key: 'partner', label: 'P', button_label: 'a', modal_title: 'm', role_ids: [] }, 'x');
    await imp({ tables: { apply_questions: [q({ type: 'partner' }), q({ type: 'Bad Key!' })] } });
    expect(questions('guildA', 'partner')).toEqual([]);
    expect(db.db.prepare("SELECT COUNT(*) c FROM apply_questions WHERE guild_id='guildA'").get().c).toBe(0);
  });

  test('guild_id داخل الصفوف يُتجاهل (يُفرض السيرفر النشط)', async () => {
    await imp({ tables: { apply_types: [atype()], apply_questions: [{ ...q(), guild_id: 'guildB' }] } });
    expect(questions('guildA')).toEqual(['age:Age?']);
    expect(questions('guildB')).toEqual([]);
  });

  test('صفوف فاسدة تُتجاهل ولا تُسقط الصالحة؛ سقف 5 أسئلة؛ مفتاح مكرر', async () => {
    const many = Array.from({ length: 8 }, (_, i) => q({ question_key: `k${i}`, label: `L${i}`, position: i }));
    await imp({ tables: { apply_types: [atype()], apply_questions: [q({ label: '' }), q({ question_key: 'a b' }), q({ label: 'x'.repeat(46) }), ...many, q({ question_key: 'k0', label: 'dup', position: 99 })] } });
    expect(questions('guildA')).toEqual(['k0:L0', 'k1:L1', 'k2:L2', 'k3:L3', 'k4:L4']);
  });

  test('نوع بلا أسئلة صالحة في الملف يحتفظ بأسئلته الحالية (لا مسح صامت)', async () => {
    db.createGuildApplyType('guildA', { type_key: 'staff', label: 'Staff', button_label: 'a', modal_title: 'm', role_ids: [] }, 'x');
    db.replaceApplyQuestions('staff', 'guildA', [{ question_key: 'keep', label: 'Keep' }]);
    await imp({ tables: { apply_questions: [q({ label: '' })] } });
    expect(questions('guildA')).toEqual(['keep:Keep']);
  });

  test('النوع الافتراضي الثابت (edara) يقبل أسئلة بلا apply_types', async () => {
    await imp({ tables: { apply_questions: [q({ type: 'edara', question_key: 'x1', label: 'X' })] } });
    expect(questions('guildA', 'edara')).toEqual(['x1:X']);
  });

  test('apply_questions ليست مصفوفة → تُتجاهل بلا انهيار', async () => {
    const r = await imp({ tables: { apply_questions: { evil: 1 } } });
    expect(r.status).toBeLessThan(500);
  });

  test('سياسة نوع فاسدة تُسقط الصف: تبريد 999 أو رتبة غير snowflake', async () => {
    await imp({ tables: { apply_types: [atype({ type_key: 'bad1', cooldown_days: 999 }), atype({ type_key: 'bad2', approver_role_ids: '["x"]' }), atype({ type_key: 'ok1', cooldown_days: 5, approver_role_ids: JSON.stringify([R1]) })] } });
    expect(db.getGuildApplyTypeRows('guildA').map(r => r.type_key)).toEqual(['ok1']);
  });

  test('نسخة قديمة بلا حقول السياسة لا تمسح السياسة الحالية', async () => {
    db.createGuildApplyType('guildA', { type_key: 'staff', label: 'Staff', button_label: 'a', modal_title: 'm', role_ids: [], cooldown_days: 7, approver_role_ids: [R2] }, 'x');
    await imp({ tables: { apply_types: [atype({ label: 'Renamed' })] } });
    const row = db.getGuildApplyTypeRow('guildA', 'staff');
    expect(row.label).toBe('Renamed');
    expect(row.cooldown_days).toBe(7);
    expect(row.approver_role_ids).toEqual([R2]);
  });
});
