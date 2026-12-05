const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { createFakeRouter, invoke } = require('./helpers/fakeRouter');

const CH = '111111111111111111', CH2 = '112111111111111111';
const R_OK = '222222222222222222', R_ADMIN = '333333333333333333', R_ABOVE = '444444444444444444', R_MANAGED = '555555555555555555';

function mkGuild(id = 'gA') {
  const sent = [];
  const roles = new Map([
    [R_OK, { id: R_OK, position: 1, managed: false, permissions: { bitfield: 0n } }],
    [R_ADMIN, { id: R_ADMIN, position: 1, managed: false, permissions: { bitfield: 8n } }],
    [R_ABOVE, { id: R_ABOVE, position: 99, managed: false, permissions: { bitfield: 0n } }],
    [R_MANAGED, { id: R_MANAGED, position: 1, managed: true, permissions: { bitfield: 0n } }],
    [id, { id, position: 0, managed: false, permissions: { bitfield: 0n } }],
  ]);
  const channel = { isTextBased: () => true, send: jest.fn(async (p) => { sent.push(p); }) };
  return {
    id, name: 'Guild', memberCount: 42, sent, channel,
    roles: { cache: roles }, channels: { cache: new Map([[CH, channel]]) },
    members: { me: { roles: { highest: { position: 10 } } } },
  };
}
function mkMember(guild, id = '900000000000000001', bot = false) {
  return { id, guild, displayName: 'Dude', user: { id, username: 'dude', bot }, roles: { add: jest.fn(async () => {}), remove: jest.fn(async () => {}) }, send: jest.fn(async () => {}) };
}

describe('automationEngine', () => {
  let db, tmpPath, E;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); E = require('../utils/automationEngine'); E.clearRuleCache(); });
  afterEach(() => cleanupTestDb(tmpPath));

  const addRule = (guildId, over = {}) => db.createAutomationRule(guildId, {
    name: 'r', trigger_type: 'member_join', trigger_config: {}, cooldown_seconds: 0,
    actions: [{ type: 'add_role', roleId: R_OK }], ...over,
  }, 'admin');

  describe('validateRuleInput', () => {
    const base = { name: 'n', trigger_type: 'member_join', actions: [{ type: 'add_role', role_id: R_OK }] };
    test('صالح', () => expect(E.validateRuleInput(base).value).toMatchObject({ name: 'n', cooldown_seconds: 0, actions: [{ type: 'add_role', roleId: R_OK }] }));
    test.each([
      ['اسم فارغ', { name: ' ' }, 'invalidName'],
      ['اسم طويل', { name: 'x'.repeat(61) }, 'invalidName'],
      ['مشغّل مجهول', { trigger_type: 'x' }, 'invalidTrigger'],
      ['بلا إجراءات', { actions: [] }, 'invalidActionCount'],
      ['أكثر من 3', { actions: Array(4).fill({ type: 'add_role', role_id: R_OK }) }, 'invalidActionCount'],
      ['رتبة غير رقمية', { actions: [{ type: 'add_role', role_id: 'x' }] }, 'invalidRole'],
      ['نص فارغ', { actions: [{ type: 'send_dm', text: ' ' }] }, 'invalidText'],
      ['نص طويل', { actions: [{ type: 'send_dm', text: 'x'.repeat(1501) }] }, 'invalidText'],
      ['إجراء مجهول', { actions: [{ type: 'ban' }] }, 'invalidAction'],
      ['قناة رسالة ناقصة', { actions: [{ type: 'send_channel_message', text: 'hi' }] }, 'invalidChannel'],
      ['تبريد سالب', { cooldown_seconds: '-1' }, 'invalidCooldown'],
      ['تبريد ضخم', { cooldown_seconds: '90000' }, 'invalidCooldown'],
      ['كلمة قصيرة', { trigger_type: 'message_keyword', keyword: 'a' }, 'invalidKeyword'],
      ['كلمة بتبريد منخفض', { trigger_type: 'message_keyword', keyword: 'hello', cooldown_seconds: '1' }, 'cooldownTooLow'],
      ['مغادرة + رتبة', { trigger_type: 'member_leave' }, 'invalidAction'],
    ])('يُرفض: %s', (_n, over, err) => expect(E.validateRuleInput({ ...base, ...over }).error).toBe(err));

    test('مغادرة: رسالة قناة فقط مسموحة', () => {
      expect(E.validateRuleInput({ name: 'n', trigger_type: 'member_leave', actions: [{ type: 'send_channel_message', channel_id: CH, text: 'bye {username}' }] }).value).toBeTruthy();
    });
    test('الكلمة المفتاحية: تبريد افتراضي 60 وتُخفَّض للأحرف الصغيرة', () => {
      const v = E.validateRuleInput({ ...base, trigger_type: 'message_keyword', keyword: ' HeLLo ', actions: [{ type: 'send_dm', text: 'hi' }] }).value;
      expect(v.cooldown_seconds).toBe(60);
      expect(v.trigger_config.keyword).toBe('hello');
    });
  });

  test('hasDangerousPermissions', () => {
    expect(E.hasDangerousPermissions('8')).toBe(true);        // Administrator
    expect(E.hasDangerousPermissions(0x10000000n)).toBe(true); // ManageRoles
    expect(E.hasDangerousPermissions('0')).toBe(false);
    expect(E.hasDangerousPermissions('1024')).toBe(false);     // ViewChannel
    expect(E.hasDangerousPermissions('garbage')).toBe(true);   // لا نفهمها = خطرة
  });

  test('matchesKeyword: contains / whole / قناة', () => {
    expect(E.matchesKeyword({ keyword: 'hello', matchMode: 'contains' }, 'Say HELLO!', 'c')).toBe(true);
    expect(E.matchesKeyword({ keyword: 'cat', matchMode: 'whole' }, 'concatenate', 'c')).toBe(false);
    expect(E.matchesKeyword({ keyword: 'cat', matchMode: 'whole' }, 'a cat.', 'c')).toBe(true);
    expect(E.matchesKeyword({ keyword: 'سلام', matchMode: 'whole' }, 'قال سلام للجميع', 'c')).toBe(true);
    expect(E.matchesKeyword({ keyword: 'hi', matchMode: 'contains', channelId: 'x' }, 'hi', 'y')).toBe(false);
  });

  describe('fireTrigger', () => {
    test('انضمام: يمنح الرتبة ويسجّل تشغيلاً ناجحاً', async () => {
      const g = mkGuild(); const m = mkMember(g); addRule('gA');
      expect(await E.fireTrigger(g, m, 'member_join')).toBe(1);
      expect(m.roles.add).toHaveBeenCalledWith(R_OK, expect.any(String));
      expect(db.getAutomationRuns('gA')[0]).toMatchObject({ status: 'ok', user_id: m.id });
      expect(db.getAutomationRules('gA')[0].run_count).toBe(1);
    });

    test('عزل: قواعد سيرفر آخر لا تعمل', async () => {
      const g = mkGuild('gA'); const m = mkMember(g); addRule('gB');
      expect(await E.fireTrigger(g, m, 'member_join')).toBe(0);
      expect(m.roles.add).not.toHaveBeenCalled();
    });

    test('قاعدة معطّلة لا تعمل', async () => {
      const g = mkGuild(); const m = mkMember(g); const id = addRule('gA');
      db.setAutomationRuleActive('gA', id, false);
      expect(await E.fireTrigger(g, m, 'member_join')).toBe(0);
    });

    test('البوتات لا تُشغّل القواعد', async () => {
      const g = mkGuild(); addRule('gA');
      expect(await E.fireTrigger(g, mkMember(g, '9', true), 'member_join')).toBe(0);
    });

    test('تبريد: التشغيل الثاني خلال المدة يُتجاهل، ولعضو آخر يعمل', async () => {
      const g = mkGuild(); addRule('gA', { cooldown_seconds: 3600 });
      const m1 = mkMember(g, '900000000000000001'), m2 = mkMember(g, '900000000000000002');
      expect(await E.fireTrigger(g, m1, 'member_join')).toBe(1);
      expect(await E.fireTrigger(g, m1, 'member_join')).toBe(0);
      expect(await E.fireTrigger(g, m2, 'member_join')).toBe(1);
      expect(m1.roles.add).toHaveBeenCalledTimes(1);
    });

    test('تزامن: حدثان متزامنان لنفس (قاعدة، عضو) → تنفيذ واحد فقط (حجز ذرّي)', async () => {
      const g = mkGuild(); const m = mkMember(g); addRule('gA', { cooldown_seconds: 3600 });
      const res = await Promise.all([E.fireTrigger(g, m, 'member_join'), E.fireTrigger(g, m, 'member_join'), E.fireTrigger(g, m, 'member_join')]);
      expect(res.reduce((a, b) => a + b, 0)).toBe(1);
      expect(m.roles.add).toHaveBeenCalledTimes(1);
    });

    test('claimAutomationCooldown ذرّي: ينجح مرة ثم يفشل ثم ينجح بعد المدة', () => {
      expect(db.claimAutomationCooldown(1, 'u', 1000, 10_000)).toBe(true);
      expect(db.claimAutomationCooldown(1, 'u', 1000, 10_500)).toBe(false);
      expect(db.claimAutomationCooldown(1, 'u', 1000, 11_000)).toBe(true);
    });

    test.each([
      ['رتبة خطرة (Administrator)', R_ADMIN, 'role_dangerous'],
      ['رتبة فوق البوت', R_ABOVE, 'role_above_bot'],
      ['رتبة managed', R_MANAGED, 'role_managed'],
      ['@everyone', 'gA', 'role_everyone'],
      ['رتبة غير موجودة', '777777777777777777', 'role_missing'],
    ])('وقت التنفيذ يرفض: %s (حتى لو حُفظت بالقاعدة)', async (_n, roleId, reason) => {
      const g = mkGuild(); const m = mkMember(g); addRule('gA', { actions: [{ type: 'add_role', roleId }] });
      await E.fireTrigger(g, m, 'member_join');
      expect(m.roles.add).not.toHaveBeenCalled();
      expect(db.getAutomationRuns('gA')[0]).toMatchObject({ status: 'failed' });
      expect(db.getAutomationRuns('gA')[0].detail).toContain(reason);
    });

    test('فشل إجراء لا يوقف بقية الإجراءات (partial) ولا بقية القواعد', async () => {
      const g = mkGuild(); const m = mkMember(g);
      addRule('gA', { name: 'first', actions: [{ type: 'add_role', roleId: R_ADMIN }, { type: 'send_dm', text: 'hello {username}' }] });
      addRule('gA', { name: 'second', actions: [{ type: 'add_role', roleId: R_OK }] });
      expect(await E.fireTrigger(g, m, 'member_join')).toBe(2);
      expect(m.send).toHaveBeenCalledWith(expect.objectContaining({ content: 'hello dude' }));
      expect(m.roles.add).toHaveBeenCalledWith(R_OK, expect.any(String));
      const runs = db.getAutomationRuns('gA');
      expect(runs.find(r => r.rule_name === 'first').status).toBe('partial');
      expect(runs.find(r => r.rule_name === 'second').status).toBe('ok');
    });

    test('رسالة القناة: متغيرات + allowedMentions مقيّدة (لا @everyone/@role)', async () => {
      const g = mkGuild(); const m = mkMember(g);
      addRule('gA', { trigger_type: 'member_join', actions: [{ type: 'send_channel_message', channelId: CH, text: 'Hi {user} @everyone {server} {membercount}' }] });
      await E.fireTrigger(g, m, 'member_join');
      expect(g.sent[0].content).toBe(`Hi <@${m.id}> @everyone Guild 42`);
      expect(g.sent[0].allowedMentions).toEqual({ parse: [], users: [m.id] });
    });

    test('قناة من سيرفر آخر (غير موجودة بكاش هذا السيرفر) تفشل ولا ترسل', async () => {
      const g = mkGuild(); const m = mkMember(g);
      addRule('gA', { actions: [{ type: 'send_channel_message', channelId: CH2, text: 'x' }] });
      await E.fireTrigger(g, m, 'member_join');
      expect(g.channel.send).not.toHaveBeenCalled();
      expect(db.getAutomationRuns('gA')[0].detail).toContain('channel_missing');
    });

    test('كلمة مفتاحية: تطابق فقط، وبقناة محددة، ومع تبريد', async () => {
      const g = mkGuild(); const m = mkMember(g);
      addRule('gA', { trigger_type: 'message_keyword', trigger_config: { keyword: 'help', matchMode: 'contains', channelId: CH }, cooldown_seconds: 60, actions: [{ type: 'send_dm', text: 'on it' }] });
      E.clearRuleCache();
      expect(await E.fireTrigger(g, m, 'message_keyword', { content: 'nothing', channelId: CH })).toBe(0);
      expect(await E.fireTrigger(g, m, 'message_keyword', { content: 'HELP me', channelId: CH2 })).toBe(0);
      expect(await E.fireTrigger(g, m, 'message_keyword', { content: 'HELP me', channelId: CH })).toBe(1);
      expect(await E.fireTrigger(g, m, 'message_keyword', { content: 'help again', channelId: CH })).toBe(0);
      expect(m.send).toHaveBeenCalledTimes(1);
    });

    test('مغادرة: رسالة قناة تعمل', async () => {
      const g = mkGuild(); const m = mkMember(g);
      addRule('gA', { trigger_type: 'member_leave', actions: [{ type: 'send_channel_message', channelId: CH, text: 'bye {username}' }] });
      expect(await E.fireTrigger(g, m, 'member_leave')).toBe(1);
      expect(g.sent[0].content).toBe('bye dude');
    });

    test('لا ترمي أبداً (guild/member ناقصان)', async () => {
      expect(await E.fireTrigger(null, null, 'member_join')).toBe(0);
    });
  });

  describe('مسارات الإدارة', () => {
    let router, flashes, discordApi;
    beforeEach(() => {
      router = createFakeRouter(); flashes = [];
      discordApi = {
        getGuildChannels: jest.fn(async () => [{ id: CH, name: 'general', type: 0 }]),
        getGuildRoles: jest.fn(async () => [
          { id: R_OK, name: 'member', permissions: '0', managed: false },
          { id: R_ADMIN, name: 'admin', permissions: '8', managed: false },
          { id: R_MANAGED, name: 'bot', permissions: '0', managed: true },
        ]),
      };
      require('../dashboard/routes/admin/automations')(router, { db, discordApi, setFlash: (r, t, m) => flashes.push([t, m]) });
    });
    const last = () => flashes[flashes.length - 1];
    const body = (o = {}) => ({ name: 'Welcome', trigger_type: 'member_join', a1_type: 'add_role', a1_role: R_OK, ...o });
    const create = (guildId, b) => invoke(router, 'POST /admin/automations/create', { guildId, body: body(b) });

    test('إنشاء صالح', async () => {
      await create('gA');
      expect(last()[0]).toBe('success');
      expect(db.getAutomationRules('gA')[0]).toMatchObject({ name: 'Welcome', actions: [{ type: 'add_role', roleId: R_OK }], active: true });
    });

    test.each([
      ['رتبة خطرة', { a1_role: R_ADMIN }],
      ['رتبة managed', { a1_role: R_MANAGED }],
      ['رتبة مجهولة', { a1_role: '888888888888888888' }],
      ['قناة ليست بالسيرفر', { a1_type: 'send_channel_message', a1_channel: '999999999999999999', a1_text: 'x' }],
      ['قناة المشغّل خارج السيرفر', { trigger_type: 'message_keyword', keyword: 'hi', trigger_channel: '999999999999999999', a1_type: 'send_dm', a1_text: 'x' }],
    ])('يُرفض: %s', async (_n, over) => {
      await create('gA', over);
      expect(last()[0]).toBe('error');
      expect(db.countAutomationRules('gA')).toBe(0);
    });

    test('فشل ديسكورد = رفض (لا حفظ بلا تحقق)', async () => {
      discordApi.getGuildRoles.mockRejectedValueOnce(new Error('down'));
      await create('gA');
      expect(last()[0]).toBe('error');
      expect(db.countAutomationRules('gA')).toBe(0);
    });

    test('حد القواعد الفعّالة 25', async () => {
      for (let i = 0; i < 27; i++) await create('gA', { name: `r${i}` });
      expect(db.countAutomationRules('gA')).toBe(25);
    });

    test('تعديل/تبديل قاعدة سيرفر آخر لا يؤثر', async () => {
      await create('gA');
      const id = db.getAutomationRules('gA')[0].id;
      await invoke(router, 'POST /admin/automations/:id/update', { guildId: 'gB', params: { id: String(id) }, body: body({ name: 'Hacked' }) });
      await invoke(router, 'POST /admin/automations/:id/toggle', { guildId: 'gB', params: { id: String(id) }, body: { state: 'off' } });
      expect(db.getAutomationRule('gA', id)).toMatchObject({ name: 'Welcome', active: true });
    });

    test('تحديث وتعطيل/تفعيل', async () => {
      await create('gA');
      const id = db.getAutomationRules('gA')[0].id;
      await invoke(router, 'POST /admin/automations/:id/update', { guildId: 'gA', params: { id: String(id) }, body: body({ name: 'Renamed', cooldown_seconds: '30' }) });
      expect(db.getAutomationRule('gA', id)).toMatchObject({ name: 'Renamed', cooldown_seconds: 30 });
      await invoke(router, 'POST /admin/automations/:id/toggle', { guildId: 'gA', params: { id: String(id) }, body: { state: 'off' } });
      expect(db.getAutomationRule('gA', id).active).toBe(false);
    });

    test('لا مسار حذف أبداً', () => {
      expect(Object.keys(router.routes).filter(k => /delete|remove/i.test(k))).toEqual([]);
    });

    test('صفحة العرض: قواعد وسجل هذا السيرفر فقط، والرتب الخطرة لا تُعرض', async () => {
      await create('gA'); await create('gB', { name: 'other' });
      const { res } = await invoke(router, 'GET /admin/automations', { guildId: 'gA' });
      expect(res.rendered.data.rules.map(r => r.name)).toEqual(['Welcome']);
      expect(res.rendered.data.roles.map(r => r.id)).toEqual([R_OK]);
    });
  });

  describe('القالب', () => {
    const ejs = require('ejs'), fs = require('fs'), path = require('path');
    const dir = path.join(__dirname, '../dashboard/views/admin');
    const file = path.join(dir, 'automations.ejs');
    const src = fs.readFileSync(file, 'utf8').replace(/<%- include\('\.\.\/partials\/[^)]*\) %>/g, '');
    test('يُرندر مع CSRF بكل نموذج ويهرّب الأسماء/النصوص (XSS)', () => {
      const evil = '<img src=x onerror=alert(1)>';
      const html = ejs.render(src, {
        csrfToken: 'tok', t: (k) => k, apiError: null, maxActions: 3, delayedMax: 500, limits: { perRule: 120, perGuild: 600, usedGuild: 0, maxDepth: 2, autoDisable: 10 }, voiceChannels: [], allRoles: [],
        delayed: { counts: { pending: 1 }, recent: [{ rule_name: evil, rule_id: 1, user_id: '1', action_type: 'send_dm', status: 'failed', detail: evil, run_at_ms: 0 }] }, triggers: [], actionsByTrigger: {}, names: {},
        channels: [{ id: CH, name: 'general' }], roles: [{ id: R_OK, name: evil }],
        rules: [{ id: 1, name: evil, trigger_type: 'member_join', trigger_config: {}, actions: [{ type: 'send_dm', text: evil }], cooldown_seconds: 0, active: true, run_count: 2, last_run_at: null }],
        runs: [{ rule_name: evil, rule_id: 1, user_id: '1', status: 'ok', detail: evil, created_at: 'x' }],
      }, { filename: file });
      expect(html).not.toContain('<img src=x');
      expect(html).toContain('&lt;img');
      expect(html.match(/name="_csrf"/g).length).toBe(html.match(/<form /g).length);
    });
  });

  test('الخطافات مسجّلة بأحداث البوت (حارس ثابت)', () => {
    const fs = require('fs'), path = require('path');
    const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    expect(rd('events/guildMemberAdd.js')).toMatch(/fireTrigger\(member\.guild, member, 'member_join'\)/);
    expect(rd('events/guildMemberRemove.js')).toMatch(/fireTrigger\(member\.guild, member, 'member_leave'\)/);
    expect(rd('events/messageCreate.js')).toMatch(/fireAutomation\(message\.guild, message\.member, 'message_keyword'/);
  });
});
