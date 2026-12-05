const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { createFakeRouter, invoke } = require('./helpers/fakeRouter');

const CH = '111111111111111111', CH_FOREIGN = '999999999999999999';
const R1 = '222222222222222222', R2 = '333333333333333333';

describe('أنواع التقديم لكل سيرفر', () => {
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

  const create = (guildId, over = {}) => invoke(router, 'POST /admin/application-types/create', {
    guildId, body: { type_key: 'staff', label: 'Staff', ...over },
  });
  const last = () => flashes[flashes.length - 1];

  describe('المحلّل (resolver)', () => {
    test('سيرفر بلا أنواع → الافتراضي الثابت (سلوك قديم محفوظ)', () => {
      expect(Object.keys(T.getApplicableTypes('g1'))).toEqual(['edara']);
      expect(T.resolveType('g1', 'edara').custom).toBe(false);
    });

    test('أول نوع مخصّص يستبدل الافتراضي للتقديم الجديد، لكن الافتراضي يبقى قابلاً للحسم/العرض', async () => {
      await create('g1');
      expect(Object.keys(T.getApplicableTypes('g1'))).toEqual(['staff']);
      expect(T.resolveType('g1', 'edara')).toBeTruthy(); // طلبات قديمة
    });

    test('عزل: أنواع سيرفر لا تظهر ولا تُحسم في سيرفر آخر', async () => {
      await create('g1');
      expect(T.resolveType('g2', 'staff')).toBeUndefined();
      expect(Object.keys(T.getApplicableTypes('g2'))).toEqual(['edara']);
    });

    test('المعطّل لا يُقبل للتقديم لكنه يُحسم', async () => {
      await create('g1');
      db.replaceApplyQuestions('staff', 'g1', [{ question_key: 'q1', label: 'Q' }]);
      db.setGuildApplyTypeActive('g1', 'staff', false);
      expect(T.getApplicableTypes('g1').staff).toBeUndefined();
      expect(T.resolveType('g1', 'staff').active).toBe(false);
    });

    test('نوع جديد لا يرث قناة/رتب ثابتة عالمية؛ المتبنّى من الافتراضي يرثها', async () => {
      await create('g1');
      expect(T.getReviewChannelId('g1', 'staff')).toBeNull();
      expect(T.getApprovedRoleIds('g1', 'staff')).toEqual([]);
      const stat = require('../utils/applyConfig');
      stat.Types.edara.ChannelLog = '900000000000000002';
      stat.Types.edara.RoleId = ['900000000000000003'];
      await invoke(router, 'POST /admin/application-types/adopt-defaults', { guildId: 'g9' });
      expect(T.getReviewChannelId('g9', 'edara')).toBe(stat.Types.edara.ChannelLog);
      expect(T.getApprovedRoleIds('g9', 'edara')).toEqual(stat.Types.edara.RoleId);
    });

    test('قناة ورتب النوع الصريحة هي المستخدمة', async () => {
      await create('g1', { review_channel_id: CH, role_ids: [R1, R2] });
      expect(T.getReviewChannelId('g1', 'staff')).toBe(CH);
      expect(T.getApprovedRoleIds('g1', 'staff')).toEqual([R1, R2]);
    });

    test('أسئلة النوع المخصّص من نموذج السيرفر؛ بلا أسئلة → فارغ', async () => {
      await create('g1');
      expect(T.getTypeQuestions('g1', 'staff')).toEqual([]);
      db.replaceApplyQuestions('staff', 'g1', [{ question_key: 'a', label: 'A?' }]);
      expect(T.getTypeQuestions('g1', 'staff')).toEqual([{ id: 'a', label: 'A?' }]);
      expect(T.getTypeQuestions('g2', 'staff')).toEqual([]);
    });
  });

  describe('مسارات الإدارة', () => {
    test('إنشاء صالح', async () => {
      await create('g1', { review_channel_id: CH, role_ids: [R1] });
      expect(last()[0]).toBe('success');
      expect(db.getGuildApplyTypeRow('g1', 'staff')).toMatchObject({ label: 'Staff', button_label: 'Staff', modal_title: 'Staff', review_channel_id: CH, role_ids: [R1], active: true });
    });

    test.each([
      ['مفتاح غير صالح', { type_key: 'Bad Key!' }],
      ['مفتاح قصير', { type_key: 'a' }],
      ['اسم فارغ', { label: ' ' }],
      ['اسم طويل', { label: 'x'.repeat(41) }],
      ['عنوان مودال > 45', { modal_title: 'x'.repeat(46) }],
      ['قناة ليست بالسيرفر', { review_channel_id: CH_FOREIGN }],
      ['قناة غير رقمية', { review_channel_id: 'abc' }],
      ['رتبة مجهولة', { role_ids: ['444444444444444444'] }],
      ['رتبة غير رقمية', { role_ids: ['x'] }],
      ['أكثر من 10 رتب', { role_ids: Array.from({ length: 11 }, (_, i) => `5555555555555555${String(10 + i)}`) }],
      ['مفتاح محجوز للافتراضي', { type_key: 'edara' }],
    ])('يُرفض: %s', async (_n, over) => {
      await create('g1', over);
      expect(last()[0]).toBe('error');
      expect(db.countGuildApplyTypes('g1')).toBe(0);
    });

    test('تكرار المفتاح لا يستبدل بصمت', async () => {
      await create('g1', { label: 'First' });
      await create('g1', { label: 'Second' });
      expect(last()[0]).toBe('error');
      expect(db.getGuildApplyTypeRow('g1', 'staff').label).toBe('First');
    });

    test('نفس المفتاح مسموح بسيرفرين مختلفين', async () => {
      await create('g1'); await create('g2');
      expect(db.countGuildApplyTypes('g1')).toBe(1);
      expect(db.countGuildApplyTypes('g2')).toBe(1);
    });

    test('حد 10 أنواع', async () => {
      for (let i = 0; i < 12; i++) await create('g1', { type_key: `type_${i}`, label: `T${i}` });
      expect(db.countGuildApplyTypes('g1')).toBe(10);
    });

    test('فشل ديسكورد أثناء التحقق = رفض (لا حفظ بلا تحقق)', async () => {
      discordApi.getGuildChannels.mockRejectedValueOnce(new Error('down'));
      await create('g1', { review_channel_id: CH });
      expect(last()[0]).toBe('error');
      expect(db.countGuildApplyTypes('g1')).toBe(0);
    });

    test('تعديل/تبديل نوع سيرفر آخر لا يؤثر', async () => {
      await create('g1');
      db.replaceApplyQuestions('staff', 'g1', [{ question_key: 'a', label: 'A' }]);
      await invoke(router, 'POST /admin/application-types/:key/update', { guildId: 'g2', params: { key: 'staff' }, body: { label: 'Hacked' } });
      await invoke(router, 'POST /admin/application-types/:key/toggle', { guildId: 'g2', params: { key: 'staff' }, body: { state: 'off' } });
      expect(db.getGuildApplyTypeRow('g1', 'staff')).toMatchObject({ label: 'Staff', active: true });
    });

    test('تفعيل نوع بلا أسئلة مرفوض؛ بعد إضافتها يُقبل', async () => {
      await create('g1');
      db.setGuildApplyTypeActive('g1', 'staff', false);
      await invoke(router, 'POST /admin/application-types/:key/toggle', { guildId: 'g1', params: { key: 'staff' }, body: { state: 'on' } });
      expect(db.getGuildApplyTypeRow('g1', 'staff').active).toBe(false);
      db.replaceApplyQuestions('staff', 'g1', [{ question_key: 'a', label: 'A' }]);
      await invoke(router, 'POST /admin/application-types/:key/toggle', { guildId: 'g1', params: { key: 'staff' }, body: { state: 'on' } });
      expect(db.getGuildApplyTypeRow('g1', 'staff').active).toBe(true);
    });

    test('تحديث يغيّر الحقول ولا يغيّر المفتاح', async () => {
      await create('g1');
      await invoke(router, 'POST /admin/application-types/:key/update', { guildId: 'g1', params: { key: 'staff' }, body: { label: 'Mods', review_channel_id: CH, role_ids: [R2] } });
      expect(db.getGuildApplyTypeRow('g1', 'staff')).toMatchObject({ type_key: 'staff', label: 'Mods', review_channel_id: CH, role_ids: [R2] });
    });

    test('تبنّي الافتراضي ينسخ الأسئلة ولا يحذف شيئاً، ويُرفض لو السيرفر عنده أنواع', async () => {
      await invoke(router, 'POST /admin/application-types/adopt-defaults', { guildId: 'g1' });
      expect(db.getGuildApplyTypeRow('g1', 'edara')).toBeTruthy();
      expect(T.getTypeQuestions('g1', 'edara').length).toBeGreaterThan(0);
      await invoke(router, 'POST /admin/application-types/adopt-defaults', { guildId: 'g1' });
      expect(last()[0]).toBe('error');
      expect(db.countGuildApplyTypes('g1')).toBe(1);
    });

    test('لا مسار حذف أبداً (التعطيل فقط)', () => {
      expect(Object.keys(router.routes).filter(k => /delete|remove/i.test(k))).toEqual([]);
    });

    test('صفحة العرض ترندر أنواع هذا السيرفر فقط', async () => {
      await create('g1'); await create('g2', { type_key: 'other', label: 'Other' });
      const { res } = await invoke(router, 'GET /admin/application-types', { guildId: 'g1' });
      expect(res.rendered.data.types.map(t => t.key)).toEqual(['staff']);
    });
  });

  describe('البوت والتقديم', () => {
    test('بانل: أزرار نوع السيرفر فقط، 5 بالصف وحد أقصى 10', async () => {
      for (let i = 0; i < 10; i++) await create('g1', { type_key: `type_${i}`, label: `T${i}` });
      const { buildApplyPanel } = require('../utils/applyPanel');
      const p = buildApplyPanel(true, 'g1');
      expect(p.components).toHaveLength(2);
      expect(p.components.map(r => r.components.length)).toEqual([5, 5]);
      const other = buildApplyPanel(true, 'g2');
      expect(other.components[0].components.map(c => c.data.custom_id)).toEqual(['apply_button_edara']);
    });

    test('أزرار REST الخام للداشبورد: نفس القواعد', async () => {
      await create('g1');
      const rows = T.panelButtonRows(T.getApplicableTypes('g1'), false);
      expect(rows[0].components[0]).toMatchObject({ custom_id: 'apply_button_staff', disabled: true });
    });

    test('/result autocomplete: أقسام هذا السيرفر فقط (المعطّل موسوم)', async () => {
      await create('g1', { label: 'Staff' }); await create('g1', { type_key: 'partner', label: 'Partner' }); await create('g2', { type_key: 'other', label: 'Other' });
      db.replaceApplyQuestions('partner', 'g1', [{ question_key: 'a', label: 'A' }]);
      db.setGuildApplyTypeActive('g1', 'partner', false);
      const cmd = require('../commands/apply/result');
      let out;
      await cmd.autocomplete({ guildId: 'g1', options: { getFocused: () => '' }, respond: async (x) => { out = x; } });
      expect(out.map(o => o.value).sort()).toEqual(['partner', 'staff']);
      expect(out.find(o => o.value === 'partner').name).toMatch(/معطّل/);
      await cmd.autocomplete({ guildId: 'g1', options: { getFocused: () => 'par' }, respond: async (x) => { out = x; } });
      expect(out.map(o => o.value)).toEqual(['partner']);
      expect(cmd.data.toJSON().options.find(o => o.name === 'type')).toMatchObject({ autocomplete: true });
    });

    test('زر تقديم لنوع معطّل أو لسيرفر آخر → رفض بلا مودال', async () => {
      await create('g1'); db.replaceApplyQuestions('staff', 'g1', [{ question_key: 'a', label: 'A' }]);
      db.setGuildApplyTypeActive('g1', 'staff', false);
      const { handleApplyInteraction } = require('../utils/applyHandler');
      const mk = (guildId, customId) => ({ customId, guildId, user: { id: 'u1' }, isButton: () => true, isModalSubmit: () => false, reply: jest.fn(), showModal: jest.fn() });
      const i1 = mk('g1', 'apply_button_staff'); await handleApplyInteraction(i1, {});
      expect(i1.showModal).not.toHaveBeenCalled(); expect(i1.reply).toHaveBeenCalled();
      const i2 = mk('g2', 'apply_button_staff'); await handleApplyInteraction(i2, {});
      expect(i2.showModal).not.toHaveBeenCalled();
    });

    test('زر تقديم لنوع فعّال يفتح مودال بأسئلة السيرفر', async () => {
      await create('g1'); db.replaceApplyQuestions('staff', 'g1', [{ question_key: 'a', label: 'ماذا؟' }]);
      db.setApplyOpen('g1', true);
      const { handleApplyInteraction } = require('../utils/applyHandler');
      const i = { customId: 'apply_button_staff', guildId: 'g1', user: { id: 'u1' }, isButton: () => true, isModalSubmit: () => false, reply: jest.fn(), showModal: jest.fn() };
      await handleApplyInteraction(i, {});
      expect(i.showModal).toHaveBeenCalledTimes(1);
      expect(i.showModal.mock.calls[0][0].data.title).toBe('Staff');
    });

    test('تقديم الويب لنوع غير متاح لهذا السيرفر يرمي قبل أي حفظ', async () => {
      await create('g1');
      const svc = require('../dashboard/services/applyService');
      await expect(svc.submitWebApplication('g2', { id: 'u', username: 'x', avatar: '' }, 'staff', {})).rejects.toThrow('Unknown application type');
      expect(db.db.prepare('SELECT COUNT(*) c FROM applications').get().c).toBe(0);
    });

    test('قرار على نوع مخصّص يمنح رتب النوع (resolveApplicationDecision)', async () => {
      await create('g1', { role_ids: [R1] });
      const id = db.createApplication('u1', 'g1', 'staff', { a: 'x' });
      const app = db.getApplicationById(id, 'g1');
      const { resolveApplicationDecision } = require('../utils/applyHandler');
      const add = jest.fn(async () => {});
      const member = { id: 'u1', roles: { add, cache: new Map() }, user: { id: 'u1', send: jest.fn(async () => {}), username: 'u' }, send: jest.fn(async () => {}) };
      const guild = { id: 'g1', members: { fetch: async () => member }, roles: { cache: new Map([[R1, { id: R1, editable: true }]]), fetch: async () => null }, channels: { cache: new Map() }, name: 'G', iconURL: () => null };
      const r = await resolveApplicationDecision(guild, app, 'accept', 'rev1', null, null);
      expect(r.ok).toBe(true);
      expect(r.roleAssigned).toBe(true);
      expect(add).toHaveBeenCalledTimes(1);
      expect(add.mock.calls[0][0].id).toBe(R1);
      expect(db.getApplicationById(id, 'g1').status).toBe('accepted');
    });
  });
});

describe('قالب صفحة أنواع التقديم', () => {
  const ejs = require('ejs'), fs = require('fs'), path = require('path');
  const file = path.join(__dirname, '../dashboard/views/admin/application-types.ejs');
  const src = fs.readFileSync(file, 'utf8').replace(/<%- include\([^)]*\) %>/g, '');
  const base = { csrfToken: 'tok', t: (k) => k, apiError: null, maxTypes: 10, channels: [{ id: '1', name: 'rev' }], roles: [{ id: '2', name: 'r' }] };

  test('يُترجم ويُرندر مع CSRF في كل نموذج، ويهرّب الأسماء (XSS)', () => {
    const html = ejs.render(src, { ...base, usingDefaults: false, types: [
      { key: 'staff', label: '<img src=x onerror=alert(1)>', buttonLabel: 'b', modalTitle: 'm', custom: true, active: true, reviewChannelId: '1', roleIds: ['2'], questionCount: 2 },
    ] }, { filename: file });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img');
    const forms = html.match(/<form /g).length;
    expect(html.match(/name="_csrf"/g).length).toBe(forms);
    expect(html).toContain('selected');
  });

  test('الافتراضي غير المتبنّى: يعرض إشعار التحويل بلا نموذج تعديل', () => {
    const html = ejs.render(src, { ...base, usingDefaults: true, types: [{ key: 'edara', label: 'إدارة', buttonLabel: 'x', modalTitle: 'y', custom: false, active: true, questionCount: 6 }] }, { filename: file });
    expect(html).toContain('/admin/application-types/adopt-defaults');
    expect(html).not.toContain('/admin/application-types/edara/update');
  });
});
