const fs = require('fs');
const path = require('path');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const BOT = 'bot1';
const member = (id, position, extra = {}) => ({ id, roles: { highest: { position } }, bannable: true, kickable: true, moderatable: true, ...extra });
const user = (id) => ({ id, tag: `${id}#0`, send: jest.fn(async () => {}) });

function makeGuild(members, guildId = 'guildA') {
  const calls = { ban: [], kick: [], timeout: [] };
  const byId = new Map(members.map(m => [m.id, m]));
  members.forEach(m => { m.kick = async () => calls.kick.push(m.id); m.timeout = async (ms) => calls.timeout.push([m.id, ms]); });
  return {
    calls,
    guild: {
      id: guildId, name: 'G', ownerId: 'owner1', client: { user: { id: BOT } },
      channels: { cache: new Map() },
      members: { fetch: async (id) => { if (!byId.has(id)) throw new Error('Unknown Member'); return byId.get(id); } },
      bans: { create: async (id) => calls.ban.push(id), fetch: async () => new Map(), remove: async () => {} },
    },
  };
}

describe('تصعيد التحذيرات', () => {
  let db, tmpPath, mod, cfg;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); mod = require('../utils/moderation'); cfg = require('../utils/configResolver'); });
  afterEach(() => cleanupTestDb(tmpPath));
  const warnN = async (guild, n, targetId = 'target') => {
    let last;
    for (let i = 0; i < n; i++) last = await mod.warnUser(guild, user(targetId), user('mod'), `r${i + 1}`);
    return last;
  };
  const setup = () => makeGuild([member('mod', 10), member('target', 5)]);

  test('معطّل افتراضياً: 10 تحذيرات بلا أي عقوبة (لا تغيير لسلوك السيرفرات الحالية)', async () => {
    const { guild, calls } = setup();
    const last = await warnN(guild, 10);
    expect(last.count).toBe(10);
    expect(last.escalation).toBeNull();
    expect(calls.timeout.length + calls.kick.length + calls.ban.length).toBe(0);
  });

  test('تايم آوت عند العدد المضبوط بمدة الدقائق المضبوطة، مرة واحدة فقط (مطابقة دقيقة)', async () => {
    cfg.setConfig('guildA', 'MODERATION_WARN_TIMEOUT_AT', 3);
    cfg.setConfig('guildA', 'MODERATION_WARN_TIMEOUT_MINUTES', 90);
    const { guild, calls } = setup();
    expect((await warnN(guild, 2)).escalation).toBeNull();
    const third = await mod.warnUser(guild, user('target'), user('mod'), 'r3');
    expect(third.escalation).toMatchObject({ action: 'timeout', ok: true });
    expect(calls.timeout).toEqual([['target', 90 * 60000]]);
    const fourth = await mod.warnUser(guild, user('target'), user('mod'), 'r4');
    expect(fourth.escalation).toBeNull();
    expect(calls.timeout).toHaveLength(1);
  });

  test('طرد وحظر عند عتبتيهما؛ والحظر يغلب الطرد عند التساوي', async () => {
    cfg.setConfig('guildA', 'MODERATION_WARN_KICK_AT', 2);
    const a = setup();
    expect((await warnN(a.guild, 2)).escalation).toMatchObject({ action: 'kick', ok: true });
    expect(a.calls.kick).toEqual(['target']);

    cfg.setConfig('guildA', 'MODERATION_WARN_BAN_AT', 2);
    db.db.prepare('DELETE FROM warnings').run();
    const b = setup();
    expect((await warnN(b.guild, 2)).escalation).toMatchObject({ action: 'ban', ok: true });
    expect(b.calls.ban).toEqual(['target']);
    expect(b.calls.kick).toHaveLength(0);
  });

  test('الحالة التلقائية تُسجَّل بحساب البوت وبسبب يذكر العدد، برقم حالة مستقل', async () => {
    cfg.setConfig('guildA', 'MODERATION_WARN_BAN_AT', 2);
    const { guild } = setup();
    const last = await warnN(guild, 2);
    const cases = db.db.prepare('SELECT case_number, action_type, moderator_id, reason FROM mod_cases ORDER BY case_number').all();
    expect(cases.map(c => c.action_type)).toEqual(['warn', 'warn', 'ban']);
    expect(cases[2].moderator_id).toBe(BOT);
    expect(cases[2].reason).toMatch(/2/);
    expect(last.escalation.caseNumber).toBe(cases[2].case_number);
  });

  test('فشل العقوبة (البوت لا يستطيع) لا يُفشل التحذير: يبقى مسجّلاً ويُرجع escalation.ok=false بلا استثناء', async () => {
    cfg.setConfig('guildA', 'MODERATION_WARN_TIMEOUT_AT', 1);
    const { guild, calls } = makeGuild([member('mod', 10), member('target', 5, { moderatable: false })]);
    const res = await mod.warnUser(guild, user('target'), user('mod'), 'r');
    expect(res.ok).toBe(true);
    expect(res.escalation).toMatchObject({ action: 'timeout', ok: false });
    expect(res.escalation.error).toBeTruthy();
    expect(calls.timeout).toHaveLength(0);
    expect(db.db.prepare('SELECT COUNT(*) c FROM warnings').get().c).toBe(1);
  });

  test('عزل السيرفرات: عتبات سيرفر B لا تصعّد بسيرفر A', async () => {
    cfg.setConfig('guildB', 'MODERATION_WARN_BAN_AT', 1);
    const { guild, calls } = setup(); // guildA بلا إعداد
    expect((await warnN(guild, 3)).escalation).toBeNull();
    expect(calls.ban).toHaveLength(0);
  });
});

describe('warnUser يخضع لتسلسل المنفّذ', () => {
  let db, tmpPath, mod, cfg;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); mod = require('../utils/moderation'); cfg = require('../utils/configResolver'); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('مشرف أدنى لا يحذّر عضواً أعلى منه — ولا يُسجَّل شيء (حتى بدون تصعيد مفعّل)', async () => {
    const { guild } = makeGuild([member('mod', 5), member('boss', 10)]);
    const res = await mod.warnUser(guild, user('boss'), user('mod'), 'r');
    expect(res.ok).toBe(false);
    expect(db.db.prepare('SELECT COUNT(*) c FROM warnings').get().c).toBe(0);
    expect(db.db.prepare('SELECT COUNT(*) c FROM mod_cases').get().c).toBe(0);
  });

  test('لا يمكن الالتفاف على التسلسل بتكرار التحذير لتفعيل حظر تلقائي', async () => {
    cfg.setConfig('guildA', 'MODERATION_WARN_BAN_AT', 3);
    const { guild, calls } = makeGuild([member('mod', 5), member('boss', 10)]);
    for (let i = 0; i < 5; i++) await mod.warnUser(guild, user('boss'), user('mod'), 'r');
    expect(calls.ban).toHaveLength(0);
  });

  test('رتبة أعلى تحذّر بشكل طبيعي؛ وهدف ليس عضواً يُحذَّر كما قبل', async () => {
    const { guild } = makeGuild([member('mod', 10), member('low', 1)]);
    expect((await mod.warnUser(guild, user('low'), user('mod'), 'r')).ok).toBe(true);
    expect((await mod.warnUser(guild, user('outsider'), user('mod'), 'r')).ok).toBe(true);
  });
});

describe('مفاتيح الإعداد الجديدة', () => {
  const KEYS = ['MODERATION_WARN_TIMEOUT_AT', 'MODERATION_WARN_TIMEOUT_MINUTES', 'MODERATION_WARN_KICK_AT', 'MODERATION_WARN_BAN_AT'];
  const { CONFIG_MANIFEST } = require('../utils/configManifest');
  const fields = Object.fromEntries(CONFIG_MANIFEST.flatMap(g => g.fields.map(f => [f.key, { ...f, group: g.groupKey }])));

  test('مسجّلة بمجموعة moderation كأعداد صحيحة بحدود', () => {
    for (const k of KEYS) expect(fields[k]).toMatchObject({ type: 'number', integer: true, group: 'moderation' });
    expect(fields.MODERATION_WARN_BAN_AT).toMatchObject({ min: 0, max: 100 });
    expect(fields.MODERATION_WARN_TIMEOUT_MINUTES).toMatchObject({ min: 1, max: 40320 });
  });
  test('الافتراضي الثابت يعطّل الميزة', () => {
    const staticCfg = require('../utils/config');
    expect([staticCfg.MODERATION_WARN_TIMEOUT_AT, staticCfg.MODERATION_WARN_KICK_AT, staticCfg.MODERATION_WARN_BAN_AT]).toEqual([0, 0, 0]);
    expect(staticCfg.MODERATION_WARN_TIMEOUT_MINUTES).toBe(60);
  });
  test.each(['en', 'ar', 'fr'])('تسمية لكل مفتاح بملف اللغة %s', (lang) => {
    const loc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'locales', `${lang}.json`), 'utf8'));
    for (const k of KEYS) expect(typeof loc[`admin.systemConfig.field.${k}`]).toBe('string');
  });
});
