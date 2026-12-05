'use strict';
let mockRules = [];
jest.mock('../utils/database', () => ({ getCustomAutomodRules: () => mockRules, recordCustomAutomodHit: () => {}, getUserBotLanguage: () => null }));
jest.mock('../utils/moderation', () => ({ warnUser: jest.fn(async () => ({ ok: true })), timeoutUser: jest.fn(async () => ({ ok: true })) }));
jest.mock('../utils/configResolver', () => ({ getConfig: (_g, k) => (k === 'BOT_LANGUAGE' ? 'en' : undefined) }));
const fs = require('fs');
const path = require('path');
const { checkCustomAutomod, _checks, _floodHistory } = require('../utils/customAutomod');
const { RULE_TYPES } = require('../utils/automodRuleTypes');

const rule = (config = {}) => ({ id: 1, rule_type: 'message_flood', config, action: 'delete', enabled: 1, timeout_ms: null, exempt_role_ids: [] });
let seq = 0;
function msg(userId = 'U1', guildId = 'G1', extra = {}) {
  return {
    id: `m${++seq}`, content: `hello ${seq}`, guild: { id: guildId },
    author: { id: userId, bot: false, toString: () => `<@${userId}>` },
    member: { permissions: { has: () => false }, roles: { cache: { some: () => false } } },
    channel: { id: 'C1', send: () => Promise.resolve({ delete: async () => {} }) }, client: { user: { id: 'B' } },
    mentions: { users: { size: 0 }, roles: { size: 0 } }, delete: jest.fn(async () => {}), ...extra,
  };
}
let now;
beforeEach(() => { mockRules = []; _floodHistory.clear(); now = 1_700_000_000_000; jest.spyOn(Date, 'now').mockImplementation(() => now); });
afterEach(() => jest.restoreAllMocks());

test('نوع القاعدة مسجّل بمدى 3–30', () => {
  expect(RULE_TYPES.message_flood).toEqual({ emoji: '⚡', range: [3, 30] });
});

test('تحت العتبة يمر، وعند العتبة يُحجب (6 رسائل افتراضيًا خلال 10 ثوانٍ)', () => {
  const r = rule();
  for (let i = 0; i < 5; i++) { expect(_checks.checkMessageFlood(msg(), r)).toBeNull(); now += 500; }
  expect(_checks.checkMessageFlood(msg(), r)).toMatch(/flood/i);
});

test('العتبة المخصّصة تُحترم', () => {
  const r = rule({ threshold: 3 });
  expect(_checks.checkMessageFlood(msg(), r)).toBeNull();
  expect(_checks.checkMessageFlood(msg(), r)).toBeNull();
  expect(_checks.checkMessageFlood(msg(), r)).toBeTruthy();
});

test('الرسائل خارج النافذة لا تُحسب (بطء طبيعي لا يُعاقَب)', () => {
  const r = rule({ threshold: 3 });
  for (let i = 0; i < 10; i++) { expect(_checks.checkMessageFlood(msg(), r)).toBeNull(); now += 6000; }
});

test('كل عضو وكل سيرفر معزول عن غيره', () => {
  const r = rule({ threshold: 3 });
  _checks.checkMessageFlood(msg('A'), r); _checks.checkMessageFlood(msg('A'), r);
  expect(_checks.checkMessageFlood(msg('B'), r)).toBeNull();
  expect(_checks.checkMessageFlood(msg('A', 'G2'), r)).toBeNull();
  expect(_checks.checkMessageFlood(msg('A'), r)).toBeTruthy();
});

test('قاعدتان flood لا تضاعفان العدّ للرسالة نفسها (التوقيت يُسجَّل مرة واحدة بالمعرّف)', () => {
  const strict = rule({ threshold: 4 }); const loose = rule({ threshold: 6 });
  for (let i = 0; i < 3; i++) { const m = msg(); _checks.checkMessageFlood(m, strict); _checks.checkMessageFlood(m, loose); now += 300; }
  const m4 = msg();
  expect(_checks.checkMessageFlood(m4, strict)).toBeTruthy(); // الرابعة فعلًا
  expect(_checks.checkMessageFlood(m4, loose)).toBeNull();    // 4 < 6 (لو تضاعف العدّ لحُجبت)
  expect(_floodHistory.get('G1:U1')).toHaveLength(4);
});

test('سقف الذاكرة: لا يزيد السجل عن 100 توقيت لكل عضو', () => {
  const r = rule({ threshold: 30, windowMs: 3_600_000 });
  for (let i = 0; i < 250; i++) { _checks.checkMessageFlood(msg(), r); now += 10; }
  expect(_floodHistory.get('G1:U1').length).toBeLessThanOrEqual(100);
});

test('التنظيف الدوري يحذف الأعضاء الخاملين (لا تسرّب ذاكرة)', () => {
  const r = rule({ threshold: 30 });
  _checks.checkMessageFlood(msg('idle'), r);
  expect(_floodHistory.has('G1:idle')).toBe(true);
  now += 5 * 60_000;
  _checks.checkMessageFlood(msg('other'), r); // يشغّل التنظيف
  expect(_floodHistory.has('G1:idle')).toBe(false);
});

test('تكامل: الرسالة السادسة تُحذف عبر checkCustomAutomod، والأدمن مستثنى', async () => {
  mockRules = [rule()];
  const sent = [];
  for (let i = 0; i < 6; i++) { const m = msg(); sent.push(m); expect(await checkCustomAutomod(m)).toBe(i === 5); now += 200; }
  expect(sent[5].delete).toHaveBeenCalled();
  _floodHistory.clear();
  for (let i = 0; i < 8; i++) { const m = msg('ADMIN', 'G1', { member: { permissions: { has: () => true }, roles: { cache: { some: () => false } } } }); expect(await checkCustomAutomod(m)).toBe(false); }
});

test('النصوص موجودة في كل اللغات: لوحة التحكم (en/ar/fr) ونص السبب في 8 لغات للبوت', () => {
  for (const l of ['en', 'ar', 'fr']) {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'locales', `${l}.json`), 'utf8'));
    expect(d['admin.automodCustom.type.message_flood']).toBeTruthy();
    expect(d['admin.automodCustom.hintMessageFlood']).toBeTruthy();
  }
  const dir = path.join(__dirname, '..', 'utils', 'botLocales');
  for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.json'))) {
    const b = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    expect({ f, ok: /\{count\}/.test(b['automod.reason.flood'] || '') }).toEqual({ f, ok: true });
  }
  const view = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'views', 'admin', 'automod-custom-section.ejs'), 'utf8');
  expect(view).toContain("message_flood: '<%= t('admin.automodCustom.hintMessageFlood') %>'");
});
