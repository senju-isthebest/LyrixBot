const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { createFakeRouter, invoke } = require('./helpers/fakeRouter');

const CH = '111111111111111111', VC = '123123123123123123';
const R_A = '222222222222222222', R_B = '333333333333333333', R_C = '444444444444444444';

function mkGuild(id = 'gA') {
  const mk = (rid) => [rid, { id: rid, position: 1, managed: false, permissions: { bitfield: 0n } }];
  const channel = { isTextBased: () => true, send: jest.fn(async () => {}) };
  return { id, name: 'G', memberCount: 5, channel, roles: { cache: new Map([mk(R_A), mk(R_B), mk(R_C), [id, { id, position: 0, managed: false, permissions: { bitfield: 0n } }]]) }, channels: { cache: new Map([[CH, channel]]) }, members: { me: { roles: { highest: { position: 10 } } } } };
}
const mkMember = (guild, id = '900000000000000001') => ({ id, guild, displayName: 'D', user: { id, username: 'd', bot: false }, roles: { add: jest.fn(async () => {}), remove: jest.fn(async () => {}) }, send: jest.fn(async () => {}) });

describe('automation guard rails', () => {
  let db, tmpPath, E;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); E = require('../utils/automationEngine'); E.clearRuleCache(); });
  afterEach(() => cleanupTestDb(tmpPath));
  const addRule = (guildId, over = {}) => db.createAutomationRule(guildId, { name: 'r', trigger_type: 'member_join', trigger_config: {}, cooldown_seconds: 0, actions: [{ type: 'send_dm', text: 'x' }], ...over }, 'admin');

  describe('validateRuleInput — مشغّلات جديدة', () => {
    const base = (o) => ({ name: 'n', actions: [{ type: 'send_dm', text: 'hi' }], ...o });
    test('role_added يتطلب رتبة مراقَبة صالحة، وتبريد افتراضي 60 وحد أدنى 5', () => {
      expect(E.validateRuleInput(base({ trigger_type: 'role_added' })).error).toBe('invalidRole');
      expect(E.validateRuleInput(base({ trigger_type: 'role_added', trigger_role: 'x' })).error).toBe('invalidRole');
      const ok = E.validateRuleInput(base({ trigger_type: 'role_removed', trigger_role: R_A }));
      expect(ok.value).toMatchObject({ trigger_config: { roleId: R_A }, cooldown_seconds: 60 });
      expect(E.validateRuleInput(base({ trigger_type: 'role_added', trigger_role: R_A, cooldown_seconds: '1' })).error).toBe('cooldownTooLow');
    });
    test('voice: قناة اختيارية (تُحقَّق شكلياً)، تبريد أدنى', () => {
      expect(E.validateRuleInput(base({ trigger_type: 'voice_join' })).value.trigger_config).toEqual({});
      expect(E.validateRuleInput(base({ trigger_type: 'voice_join', channel_id: VC })).value.trigger_config).toEqual({ channelId: VC });
      expect(E.validateRuleInput(base({ trigger_type: 'voice_leave', channel_id: 'zz' })).error).toBe('invalidChannel');
      expect(E.validateRuleInput(base({ trigger_type: 'voice_leave', cooldown_seconds: '0' })).error).toBe('cooldownTooLow');
    });
    test('level_role_earned/ticket/giveaway: رتبة اختيارية، تبريد 0 مسموح', () => {
      expect(E.validateRuleInput(base({ trigger_type: 'level_role_earned' })).value.trigger_config).toEqual({});
      expect(E.validateRuleInput(base({ trigger_type: 'level_role_earned', trigger_role: R_A })).value.trigger_config).toEqual({ roleId: R_A });
      for (const t of ['ticket_opened', 'ticket_closed', 'giveaway_ended']) expect(E.validateRuleInput(base({ trigger_type: t })).value.cooldown_seconds).toBe(0);
    });
  });

  describe('مطابقة المرشّحات + عزل السيرفرات', () => {
    test('role_added يطلق فقط للرتبة المراقَبة', async () => {
      const g = mkGuild(); const m = mkMember(g);
      addRule('gA', { trigger_type: 'role_added', trigger_config: { roleId: R_A }, cooldown_seconds: 5 });
      expect(await E.fireTrigger(g, m, 'role_added', { roleId: R_B })).toBe(0);
      expect(await E.fireTrigger(g, m, 'role_added', { roleId: R_A })).toBe(1);
      expect(m.send).toHaveBeenCalledTimes(1);
    });
    test('voice: بلا قناة = أي قناة؛ بقناة = تلك فقط', async () => {
      const g = mkGuild(); const m = mkMember(g);
      addRule('gA', { name: 'any', trigger_type: 'voice_join', cooldown_seconds: 5 });
      addRule('gA', { name: 'only', trigger_type: 'voice_join', trigger_config: { channelId: VC }, cooldown_seconds: 5 });
      expect(await E.fireTrigger(g, m, 'voice_join', { channelId: '555555555555555555' })).toBe(1);
      E.clearRuleCache();
      const m2 = mkMember(g, '900000000000000002');
      expect(await E.fireTrigger(g, m2, 'voice_join', { channelId: VC })).toBe(2);
    });
    test('قاعدة سيرفر آخر لا تُطلَق', async () => {
      const g = mkGuild('gA'); const m = mkMember(g);
      addRule('gB', { trigger_type: 'ticket_opened' });
      expect(await E.fireTrigger(g, m, 'ticket_opened', {})).toBe(0);
      expect(m.send).not.toHaveBeenCalled();
    });
    test('البوتات لا تُطلق قواعد (كما سابقاً)', async () => {
      const g = mkGuild(); const m = mkMember(g); m.user.bot = true;
      addRule('gA', { trigger_type: 'ticket_closed' });
      expect(await E.fireTrigger(g, m, 'ticket_closed', {})).toBe(0);
    });
  });

  describe('حماية الحلقات', () => {
    test('add_role الآلي يضع علامة بعمق+1 تُستهلك مرة واحدة فقط', async () => {
      const g = mkGuild(); const m = mkMember(g);
      addRule('gA', { actions: [{ type: 'add_role', roleId: R_A }] });
      await E.fireTrigger(g, m, 'member_join');
      expect(E.consumeSelfCaused('gA', m.id, R_A, 'added')).toBe(1);
      expect(E.consumeSelfCaused('gA', m.id, R_A, 'added')).toBe(0);   // استُهلكت
      expect(E.consumeSelfCaused('gB', m.id, R_A, 'added')).toBe(0);
    });
    test('فشل إضافة الرتبة يمسح العلامة (لا حدث سيأتي)', async () => {
      const g = mkGuild(); const m = mkMember(g);
      m.roles.add.mockRejectedValueOnce(new Error('Missing Permissions'));
      addRule('gA', { actions: [{ type: 'add_role', roleId: R_A }] });
      await E.fireTrigger(g, m, 'member_join');
      expect(E.consumeSelfCaused('gA', m.id, R_A, 'added')).toBe(0);
    });
    test('عمق السلسلة: حدث بعمق > MAX لا يُنفَّذ', async () => {
      const g = mkGuild(); const m = mkMember(g);
      addRule('gA', { trigger_type: 'role_added', trigger_config: { roleId: R_A }, cooldown_seconds: 5 });
      expect(await E.fireTrigger(g, m, 'role_added', { roleId: R_A, depth: E.MAX_CHAIN_DEPTH + 1 })).toBe(0);
      expect(await E.fireTrigger(g, m, 'role_added', { roleId: R_A, depth: E.MAX_CHAIN_DEPTH })).toBe(1);
    });
    test('سلسلة حقيقية A→B→C تتوقف عند العمق (محاكاة أحداث ديسكورد)', async () => {
      const g = mkGuild(); const m = mkMember(g);
      const chain = [R_A, R_B, R_C];
      addRule('gA', { name: 'a', trigger_type: 'role_added', trigger_config: { roleId: R_A }, cooldown_seconds: 5, actions: [{ type: 'add_role', roleId: R_B }] });
      addRule('gA', { name: 'b', trigger_type: 'role_added', trigger_config: { roleId: R_B }, cooldown_seconds: 5, actions: [{ type: 'add_role', roleId: R_C }] });
      addRule('gA', { name: 'c', trigger_type: 'role_added', trigger_config: { roleId: R_C }, cooldown_seconds: 5, actions: [{ type: 'add_role', roleId: R_A }] });
      let depth = 0, fired = 0, current = R_A;
      for (let i = 0; i < 10; i++) {
        const n = await E.fireTrigger(g, mkMember(g, '9000000000000000' + (10 + i)), 'role_added', { roleId: current, depth });
        fired += n;
        if (!n) break;
        const next = chain[(chain.indexOf(current) + 1) % 3];
        depth = E.consumeSelfCaused('gA', '9000000000000000' + (10 + i), next, 'added');
        current = next;
      }
      expect(fired).toBe(E.MAX_CHAIN_DEPTH + 1);   // depth 0,1,2 ينفَّذ ثم يتوقف
    });
  });

  describe('كشف الحلقات الثابت findRuleCycle', () => {
    const rule = (id, trig, watch, acts) => ({ id, active: true, trigger_type: trig, trigger_config: { roleId: watch }, actions: acts });
    const grant = (r) => ({ type: 'add_role', roleId: r }); const strip = (r) => ({ type: 'remove_role', roleId: r });
    test('حلقة ذاتية: أراقب A وأمنح A', () => {
      expect(E.findRuleCycle([], rule(undefined, 'role_added', R_A, [grant(R_A)]))).not.toBeNull();
    });
    test('حلقة ثنائية وثلاثية عبر قواعد موجودة', () => {
      const existing = [rule(1, 'role_added', R_B, [grant(R_A)])];
      expect(E.findRuleCycle(existing, rule(undefined, 'role_added', R_A, [grant(R_B)]))).not.toBeNull();
      const three = [rule(1, 'role_added', R_B, [grant(R_C)]), rule(2, 'role_added', R_C, [grant(R_A)])];
      expect(E.findRuleCycle(three, rule(undefined, 'role_added', R_A, [grant(R_B)]))).not.toBeNull();
    });
    test('بلا حلقة: سلسلة خطية، أو add/remove مختلفان', () => {
      expect(E.findRuleCycle([rule(1, 'role_added', R_B, [grant(R_C)])], rule(undefined, 'role_added', R_A, [grant(R_B)]))).toBeNull();
      expect(E.findRuleCycle([], rule(undefined, 'role_added', R_A, [strip(R_A)]))).toBeNull();
      expect(E.findRuleCycle([], { trigger_type: 'member_join', trigger_config: {}, actions: [grant(R_A)] })).toBeNull();
    });
    test('التعديل يستثني القاعدة نفسها، والمعطَّلة لا تُحسب', () => {
      const existing = [rule(5, 'role_added', R_A, [grant(R_B)])];
      expect(E.findRuleCycle(existing, { id: 5, trigger_type: 'role_added', trigger_config: { roleId: R_A }, actions: [grant(R_C)] })).toBeNull();
      const off = [{ ...rule(1, 'role_added', R_B, [grant(R_A)]), active: false }];
      expect(E.findRuleCycle(off, rule(undefined, 'role_added', R_A, [grant(R_B)]))).toBeNull();
    });
  });

  describe('ميزانية الساعة (ذرّية)', () => {
    test('سقف القاعدة والسيرفر، واسترجاع حصة السيرفر عند رفض القاعدة', () => {
      const now = 1_700_000_000_000;
      expect([1, 2, 3].map(() => db.claimAutomationBudget('gA', 7, 2, 100, now))).toEqual(['ok', 'ok', 'rule_cap']);
      expect(db.getAutomationBudgetUsage('gA', 0, now)).toBe(2);       // الحصة المسترجعة لم تُحسب
      expect(db.claimAutomationBudget('gA', 8, 5, 2, now)).toBe('guild_cap');
      expect(db.claimAutomationBudget('gB', 7, 2, 100, now)).toBe('ok');
      expect(db.claimAutomationBudget('gA', 7, 2, 100, now + 3600 * 1000)).toBe('ok'); // ساعة جديدة
    });
    test('تنظيف الصفوف القديمة', () => {
      const now = 1_700_000_000_000;
      db.claimAutomationBudget('gA', 1, 5, 5, now);
      db.claimAutomationBudget('gA', 1, 5, 5, now + 10 * 3600 * 1000);
      expect(db.db.prepare('SELECT COUNT(*) c FROM automation_budget').get().c).toBe(2); // rule + guild للساعة الأخيرة فقط
    });
    test('fireTrigger لا ينفّذ فوق السقف ويسجّل throttled مرة واحدة', async () => {
      const g = mkGuild();
      addRule('gA', { trigger_type: 'ticket_opened', cooldown_seconds: 0 });
      let fired = 0;
      for (let i = 0; i < E.MAX_RUNS_PER_RULE_HOUR + 20; i++) fired += await E.fireTrigger(g, mkMember(g, String(900000000000000100 + i)), 'ticket_opened', {});
      expect(fired).toBe(E.MAX_RUNS_PER_RULE_HOUR);
      expect(db.getAutomationRuns('gA', 500).filter(r => r.status === 'throttled')).toHaveLength(1);
    });
  });

  describe('إيقاف تلقائي عند الفشل المتكرر', () => {
    test('10 إخفاقات متتالية ⇒ تعطيل القاعدة + إشعار؛ نجاح واحد يقطع التسلسل', async () => {
      const g = mkGuild();
      const id = addRule('gA', { trigger_type: 'member_join', actions: [{ type: 'add_role', roleId: R_A }] });
      const bad = () => { const m = mkMember(g, String(900000000000000200 + Math.floor(Math.random() * 1e6))); m.roles.add.mockRejectedValue(new Error('nope')); return m; };
      for (let i = 0; i < E.AUTO_DISABLE_AFTER_FAILURES - 1; i++) await E.fireTrigger(g, bad(), 'member_join');
      expect(db.getAutomationRule('gA', id).active).toBe(true);
      await E.fireTrigger(g, mkMember(g, '900000000000000999'), 'member_join'); // نجاح
      for (let i = 0; i < E.AUTO_DISABLE_AFTER_FAILURES - 1; i++) await E.fireTrigger(g, bad(), 'member_join');
      expect(db.getAutomationRule('gA', id).active).toBe(true);
      await E.fireTrigger(g, bad(), 'member_join');
      expect(db.getAutomationRule('gA', id).active).toBe(false);
      expect(db.getNotifications('x', 'gA', 10).some(n => /Automation disabled/.test(n.title))).toBe(true);
    });
  });

  describe('خطّافات الأحداث', () => {
    test('guildMemberUpdate: يطلق role_added/role_removed فقط للفرق، ويحمل العمق من العلامة', async () => {
      const g = mkGuild(); const m = mkMember(g);
      addRule('gA', { name: 'added', trigger_type: 'role_added', trigger_config: { roleId: R_A }, cooldown_seconds: 5 });
      addRule('gA', { name: 'removed', trigger_type: 'role_removed', trigger_config: { roleId: R_B }, cooldown_seconds: 5 });
      const ev = require('../events/guildMemberUpdate');
      const roles = (...ids) => ({ cache: new Map(ids.map(i => [i, {}])) });
      const oldM = { ...m, partial: false, roles: roles(R_B) };
      const newM = { ...m, partial: false, guild: g, roles: roles(R_A) };
      await ev.execute(oldM, newM, {});
      expect(db.getAutomationRuns('gA').map(r => r.rule_name).sort()).toEqual(['added', 'removed']);
      await expect(ev.execute({ partial: true }, newM, {})).resolves.toBeUndefined();
    });
    test('guildMemberUpdate: رتبة منحتها الأتمتة بعمق 3 لا تطلق', async () => {
      const g = mkGuild(); const m = mkMember(g);
      addRule('gA', { trigger_type: 'role_added', trigger_config: { roleId: R_A }, cooldown_seconds: 5 });
      E.markSelfCaused('gA', m.id, R_A, 'added', E.MAX_CHAIN_DEPTH + 1);
      const ev = require('../events/guildMemberUpdate');
      await ev.execute({ ...m, partial: false, roles: { cache: new Map() } }, { ...m, guild: g, partial: false, roles: { cache: new Map([[R_A, {}]]) } }, {});
      expect(db.getAutomationRuns('gA')).toHaveLength(0);
    });
    test('levelRoles يطلق level_role_earned عند المنح فقط', async () => {
      const g = mkGuild(); const m = mkMember(g);
      m.roles.cache = new Map();
      db.addLevelRole ? db.addLevelRole('gA', R_A, 10) : null;
      addRule('gA', { trigger_type: 'level_role_earned', trigger_config: { roleId: R_A } });
      const lr = require('../utils/levelRoles');
      jest.spyOn(db, 'getEarnedLevelRoles');
      expect(await lr.checkLevelRoles(m, 0)).toEqual([]);
      expect(db.getAutomationRuns('gA')).toHaveLength(0);
    });
  });

  describe('مسارات الإدارة: حلقة الرتب', () => {
    let router, flashes;
    beforeEach(() => {
      router = createFakeRouter(); flashes = [];
      const discordApi = {
        getGuildChannels: jest.fn(async () => [{ id: CH, name: 'general', type: 0 }, { id: VC, name: 'vc', type: 2 }]),
        getGuildRoles: jest.fn(async () => [R_A, R_B].map(id => ({ id, name: 'r' + id.slice(0, 2), permissions: '0', managed: false }))),
      };
      require('../dashboard/routes/admin/automations')(router, { db, discordApi, setFlash: (r, t, m) => flashes.push([t, m]) });
    });
    const last = () => flashes[flashes.length - 1];
    const post = (guildId, b) => invoke(router, 'POST /admin/automations/create', { guildId, body: { name: 'x', cooldown_seconds: '60', ...b } });
    test('إنشاء قاعدة ترصد رتبة وتمنح أخرى ثم عكسها ⇒ cycleDetected', async () => {
      await post('gA', { trigger_type: 'role_added', trigger_role: R_A, a1_type: 'add_role', a1_role: R_B });
      expect(last()[0]).toBe('success');
      await post('gA', { trigger_type: 'role_added', trigger_role: R_B, a1_type: 'add_role', a1_role: R_A });
      expect(last()).toEqual(['error', 'admin.automations.flash.cycleDetected']);
      expect(db.countAutomationRules('gA')).toBe(1);
    });
    test('الحلقة تُقاس داخل السيرفر نفسه فقط', async () => {
      await post('gA', { trigger_type: 'role_added', trigger_role: R_A, a1_type: 'add_role', a1_role: R_B });
      await post('gB', { trigger_type: 'role_added', trigger_role: R_B, a1_type: 'add_role', a1_role: R_A });
      expect(last()[0]).toBe('success');
    });
    test('رتبة مراقَبة غير موجودة بالسيرفر ⇒ invalidRole؛ قناة صوتية تُقبل لمشغّل voice', async () => {
      await post('gA', { trigger_type: 'role_added', trigger_role: '777777777777777777', a1_type: 'send_dm', a1_text: 'x' });
      expect(last()).toEqual(['error', 'admin.automations.flash.invalidRole']);
      await post('gA', { trigger_type: 'voice_join', trigger_channel: VC, a1_type: 'send_dm', a1_text: 'x' });
      expect(last()[0]).toBe('success');
    });
    test('إعادة تفعيل قاعدة معطَّلة تُنشئ حلقة ⇒ مرفوضة', async () => {
      await post('gA', { trigger_type: 'role_added', trigger_role: R_A, a1_type: 'add_role', a1_role: R_B });
      const id1 = db.getAutomationRules('gA')[0].id;
      db.setAutomationRuleActive('gA', id1, false);
      await post('gA', { trigger_type: 'role_added', trigger_role: R_B, a1_type: 'add_role', a1_role: R_A });
      expect(last()[0]).toBe('success');
      await invoke(router, 'POST /admin/automations/:id/toggle', { guildId: 'gA', params: { id: String(id1) }, body: { state: 'on' } });
      expect(last()).toEqual(['error', 'admin.automations.flash.cycleDetected']);
    });
  });
});
