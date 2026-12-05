const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { createFakeRouter, invoke } = require('./helpers/fakeRouter');

const CH = '111111111111111111';
const R_OK = '222222222222222222', R_ADMIN = '333333333333333333';

function mkGuild(id = 'gA') {
  const channel = { isTextBased: () => true, send: jest.fn(async () => {}) };
  const members = new Map();
  const g = {
    id, name: 'G', memberCount: 1, channel, memberStore: members,
    roles: { cache: new Map([[R_OK, { id: R_OK, position: 1, managed: false, permissions: { bitfield: 0n } }], [R_ADMIN, { id: R_ADMIN, position: 1, managed: false, permissions: { bitfield: 8n } }]]) },
    channels: { cache: new Map([[CH, channel]]) },
  };
  g.members = { me: { roles: { highest: { position: 10 } } }, fetch: jest.fn(async (uid) => { if (!members.has(uid)) throw new Error('Unknown Member'); return members.get(uid); }) };
  return g;
}
function mkMember(guild, id = '900000000000000001') {
  const m = { id, guild, displayName: 'd', user: { id, username: 'd', bot: false }, roles: { add: jest.fn(async () => {}), remove: jest.fn(async () => {}) }, send: jest.fn(async () => {}) };
  guild.memberStore.set(id, m);
  return m;
}

describe('automation delayed actions', () => {
  let db, tmpPath, E;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); E = require('../utils/automationEngine'); E.clearRuleCache(); });
  afterEach(() => cleanupTestDb(tmpPath));

  const addRule = (guildId, actions, over = {}) => db.createAutomationRule(guildId, { name: 'r', trigger_type: 'member_join', trigger_config: {}, cooldown_seconds: 0, actions, ...over }, 'a');
  const client = (...guilds) => ({ guilds: { cache: new Map(guilds.map(g => [g.id, g])) } });
  const rows = () => db.db.prepare('SELECT * FROM automation_delayed ORDER BY id').all();

  describe('التحقق', () => {
    const v = (a, trig = 'member_join') => E.validateRuleInput({ name: 'x', trigger_type: trig, actions: [a] });
    test('تأخير صالح يُحفظ، 0/فارغ لا يُحفظ', () => {
      expect(v({ type: 'add_role', role_id: R_OK, delay_seconds: '600' }).value.actions[0]).toEqual({ type: 'add_role', roleId: R_OK, delaySeconds: 600 });
      expect(v({ type: 'add_role', role_id: R_OK, delay_seconds: '0' }).value.actions[0]).toEqual({ type: 'add_role', roleId: R_OK });
      expect(v({ type: 'add_role', role_id: R_OK }).value.actions[0].delaySeconds).toBeUndefined();
    });
    test.each(['-1', '1.5', 'abc', '604801', '99999999'])('تأخير غير صالح %s', (d) => {
      expect(v({ type: 'add_role', role_id: R_OK, delay_seconds: d }).error).toBe('invalidDelay');
    });
    test('member_leave لا يقبل تأخيراً', () => {
      expect(v({ type: 'send_channel_message', channel_id: CH, text: 'bye', delay_seconds: '60' }, 'member_leave').error).toBe('invalidDelay');
    });
  });

  describe('الجدولة', () => {
    test('إجراء مؤجّل يُحفظ بالطابور ولا يُنفَّذ فوراً، والفوري ينفَّذ', async () => {
      const g = mkGuild(); const m = mkMember(g);
      addRule('gA', [{ type: 'add_role', roleId: R_OK }, { type: 'send_dm', text: 'later', delaySeconds: 300 }]);
      await E.fireTrigger(g, m, 'member_join');
      expect(m.roles.add).toHaveBeenCalledTimes(1);
      expect(m.send).not.toHaveBeenCalled();
      const r = rows();
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ guild_id: 'gA', user_id: m.id, status: 'pending' });
      expect(r[0].run_at_ms).toBeGreaterThan(Date.now() + 290_000);
      expect(db.getAutomationRuns('gA')[0].detail).toContain('queued:1');
    });

    test('سقف المعلّق لكل سيرفر؛ سيرفر آخر غير متأثر', () => {
      for (let i = 0; i < db.AUTOMATION_DELAYED_MAX_PENDING; i++) expect(db.enqueueAutomationDelayed('gA', 1, 'u', { type: 'send_dm', text: 'x' }, 1)).not.toBeNull();
      expect(db.enqueueAutomationDelayed('gA', 1, 'u', { type: 'send_dm', text: 'x' }, 1)).toBeNull();
      expect(db.enqueueAutomationDelayed('gB', 2, 'u', { type: 'send_dm', text: 'x' }, 1)).not.toBeNull();
    });

    test('امتلاء الطابور يُسجَّل فشلاً ولا يُنفَّذ فوراً بالخطأ', async () => {
      const g = mkGuild(); const m = mkMember(g);
      for (let i = 0; i < db.AUTOMATION_DELAYED_MAX_PENDING; i++) db.enqueueAutomationDelayed('gA', 99, 'u', { type: 'send_dm', text: 'x' }, Date.now() + 1e9);
      addRule('gA', [{ type: 'send_dm', text: 'later', delaySeconds: 60 }]);
      await E.fireTrigger(g, m, 'member_join');
      expect(m.send).not.toHaveBeenCalled();
      expect(db.getAutomationRuns('gA')[0]).toMatchObject({ status: 'failed' });
    });
  });

  describe('التنفيذ', () => {
    const due = (g, m, action, ruleId, ago = 1000) => db.enqueueAutomationDelayed(g.id, ruleId, m.id, action, Date.now() - ago);

    test('ما لم يحن وقته لا يُحجز؛ ما حان يُنفَّذ مرة واحدة', async () => {
      const g = mkGuild(); const m = mkMember(g); const rid = addRule('gA', [{ type: 'add_role', roleId: R_OK, delaySeconds: 60 }]);
      db.enqueueAutomationDelayed('gA', rid, m.id, { type: 'add_role', roleId: R_OK }, Date.now() + 60_000);
      expect(await E.processDueDelayed(client(g))).toMatchObject({ done: 0 });
      due(g, m, { type: 'add_role', roleId: R_OK }, rid);
      const c = client(g);
      expect(await E.processDueDelayed(c)).toMatchObject({ done: 1 });
      expect(await E.processDueDelayed(c)).toMatchObject({ done: 0 });
      expect(m.roles.add).toHaveBeenCalledTimes(1);
    });

    test('حجز ذرّي: عاملان متزامنان لا ينفّذان نفس الصف مرتين', async () => {
      const g = mkGuild(); const m = mkMember(g); const rid = addRule('gA', [{ type: 'send_dm', text: 'x', delaySeconds: 60 }]);
      for (let i = 0; i < 5; i++) due(g, m, { type: 'send_dm', text: 'x' }, rid);
      const c = client(g);
      const [a, b] = await Promise.all([E.processDueDelayed(c), E.processDueDelayed(c)]);
      expect(a.done + b.done).toBe(5);
      expect(m.send).toHaveBeenCalledTimes(5);
    });

    test('قاعدة معطّلة أو محذوفة → cancelled بلا أثر', async () => {
      const g = mkGuild(); const m = mkMember(g); const rid = addRule('gA', [{ type: 'send_dm', text: 'x', delaySeconds: 60 }]);
      due(g, m, { type: 'send_dm', text: 'x' }, rid);
      db.db.prepare('UPDATE automation_rules SET active=0 WHERE id=?').run(rid);
      expect(await E.processDueDelayed(client(g))).toMatchObject({ cancelled: 1, done: 0 });
      expect(m.send).not.toHaveBeenCalled();
    });

    test('تعطيل القاعدة عبر setAutomationRuleActive يلغي معلّقاتها فقط', () => {
      const r1 = addRule('gA', [{ type: 'send_dm', text: 'x', delaySeconds: 60 }]); const r2 = addRule('gA', [{ type: 'send_dm', text: 'x', delaySeconds: 60 }], { name: 'r2' });
      db.enqueueAutomationDelayed('gA', r1, 'u', { type: 'send_dm', text: 'x' }, 1);
      db.enqueueAutomationDelayed('gA', r2, 'u', { type: 'send_dm', text: 'x' }, 1);
      db.setAutomationRuleActive('gA', r1, false);
      expect(rows().map(r => r.status)).toEqual(['cancelled', 'pending']);
    });

    test('عضو غادر → failed/member_left', async () => {
      const g = mkGuild(); const rid = addRule('gA', [{ type: 'send_dm', text: 'x', delaySeconds: 60 }]);
      db.enqueueAutomationDelayed('gA', rid, '123456789012345678', { type: 'send_dm', text: 'x' }, Date.now() - 1000);
      expect(await E.processDueDelayed(client(g))).toMatchObject({ failed: 1 });
      expect(rows()[0].detail).toBe('member_left');
    });

    test('إعادة التحقق: رتبة صارت خطرة وقت التنفيذ لا تُمنح', async () => {
      const g = mkGuild(); const m = mkMember(g); const rid = addRule('gA', [{ type: 'add_role', roleId: R_OK, delaySeconds: 60 }]);
      due(g, m, { type: 'add_role', roleId: R_ADMIN }, rid);
      expect(await E.processDueDelayed(client(g))).toMatchObject({ failed: 1 });
      expect(m.roles.add).not.toHaveBeenCalled();
      expect(rows()[0].detail).toBe('role_dangerous');
    });

    test('عزل: صف سيرفر لا يُنفَّذ بقاعدة/كاش سيرفر آخر', async () => {
      const gA = mkGuild('gA'); const gB = mkGuild('gB'); const mB = mkMember(gB);
      const ridA = addRule('gA', [{ type: 'send_dm', text: 'x', delaySeconds: 60 }]);
      due(gB, mB, { type: 'send_dm', text: 'x' }, ridA); // قاعدة تخص gA لكن الصف gB
      expect(await E.processDueDelayed(client(gA, gB))).toMatchObject({ cancelled: 1, done: 0 });
      expect(mB.send).not.toHaveBeenCalled();
    });

    test('سيرفر غير متاح بالكاش: يبقى pending؛ ومتأخر > يوم → expired', async () => {
      const g = mkGuild(); const m = mkMember(g); const rid = addRule('gA', [{ type: 'send_dm', text: 'x', delaySeconds: 60 }]);
      due(g, m, { type: 'send_dm', text: 'x' }, rid);
      await E.processDueDelayed(client());
      expect(rows()[0].status).toBe('pending');
      db.db.prepare('UPDATE automation_delayed SET run_at_ms = ?').run(Date.now() - 2 * 86400_000);
      expect(await E.processDueDelayed(client(g))).toMatchObject({ expired: 1, done: 0 });
      expect(m.send).not.toHaveBeenCalled();
    });

    test('running عالق (انهيار) → failed/interrupted ولا يُعاد تنفيذه', async () => {
      const g = mkGuild(); const m = mkMember(g); const rid = addRule('gA', [{ type: 'send_dm', text: 'x', delaySeconds: 60 }]);
      const id = due(g, m, { type: 'send_dm', text: 'x' }, rid);
      db.db.prepare("UPDATE automation_delayed SET status='running', claimed_at_ms=? WHERE id=?").run(Date.now() - 3600_000, id);
      await E.processDueDelayed(client(g));
      expect(rows()[0]).toMatchObject({ status: 'failed', detail: 'interrupted' });
      expect(m.send).not.toHaveBeenCalled();
    });
  });

  test('الوظيفة الدورية مسجّلة بـ ready.js (حارس ثابت)', () => {
    expect(require('fs').readFileSync(require('path').join(__dirname, '../events/ready.js'), 'utf8')).toMatch(/runJob\('AutomationDelayed'[\s\S]*processDueDelayed\(client\)/);
  });

  describe('الداشبورد والنسخ الاحتياطي', () => {
    test('المسار يمرّر a{i}_delay ويحفظه', async () => {
      const router = createFakeRouter(); const flashes = [];
      const discordApi = { getGuildChannels: async () => [{ id: CH, type: 0, name: 'c' }], getGuildRoles: async () => [{ id: R_OK, name: 'r', permissions: '0' }] };
      require('../dashboard/routes/admin/automations')(router, { db, discordApi, setFlash: (r, t, m) => flashes.push([t, m]) });
      const body = { name: 'n', trigger_type: 'member_join', a1_type: 'add_role', a1_role: R_OK, a1_delay: '3600' };
      await invoke(router, 'POST /admin/automations/create', { guildId: 'gA', body, session: { user: { id: 'u' } } });
      expect(db.getAutomationRules('gA')[0].actions[0].delaySeconds).toBe(3600);
      await invoke(router, 'POST /admin/automations/create', { guildId: 'gA', body: { ...body, name: 'n2', a1_delay: '999999' }, session: { user: { id: 'u' } } });
      expect(flashes.at(-1)[1]).toBe('admin.automations.flash.invalidDelay');
      expect(db.countAutomationRules('gA')).toBe(1);
    });

    test('استرجاع قاعدة من نسخة احتياطية يحفظ delaySeconds', () => {
      const { restoreAutomationRuleRow } = require('../dashboard/services/backupRestoreRows');
      restoreAutomationRuleRow(db, 'gA', { name: 'n', trigger_type: 'member_join', trigger_config: '{}', cooldown_seconds: 0, active: 1, actions: JSON.stringify([{ type: 'add_role', roleId: R_OK, delaySeconds: 600 }]) });
      expect(db.getAutomationRules('gA')[0].actions[0].delaySeconds).toBe(600);
    });

    test('القالب يُرندر مع الطابور', () => {
      const ejs = require('ejs'), fs = require('fs'), path = require('path');
      const dir = path.join(__dirname, '../dashboard/views/admin');
      const form = fs.readFileSync(path.join(dir, '_automation-form.ejs'), 'utf8');
      const html = ejs.render(form, { t: k => k, rule: { name: 'n', trigger_type: 'member_join', trigger_config: {}, cooldown_seconds: 0, actions: [{ type: 'add_role', roleId: R_OK, delaySeconds: 777 }] }, uid: 'x', channels: [], roles: [], maxActions: 3 });
      expect(html).toContain('name="a1_delay"');
      expect(html).toContain('<option value="777" selected>');
    });
  });
});
