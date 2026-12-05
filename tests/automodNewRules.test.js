'use strict';
let mockRules = [];
const mockTimeout = jest.fn(async () => ({ ok: true }));
const mockWarn = jest.fn(async () => ({ ok: true }));
jest.mock('../utils/database', () => ({ getCustomAutomodRules: () => mockRules, recordCustomAutomodHit: () => {}, getUserBotLanguage: () => null }));
jest.mock('../utils/moderation', () => ({ warnUser: (...a) => mockWarn(...a), timeoutUser: (...a) => mockTimeout(...a) }));
let mockCfg = {};
jest.mock('../utils/configResolver', () => ({ getConfig: (_g, k) => (k in mockCfg ? mockCfg[k] : (k === 'BOT_LANGUAGE' ? 'en' : undefined)) }));
const { checkCustomAutomod, _checks, _strikes } = require('../utils/customAutomod');

const rule = (rule_type, config = {}, action = 'delete') => ({ id: 1, rule_type, config, action, enabled: 1, timeout_ms: null, exempt_role_ids: [] });
function msg(content, extra = {}) {
  const sent = [];
  return {
    content, guild: { id: 'G1' }, author: { id: 'U1', bot: false, toString: () => '<@U1>' }, member: { permissions: { has: () => false }, roles: { cache: { some: () => false } } },
    channel: { id: 'C1', send: (o) => { sent.push(o); return Promise.resolve({ delete: async () => {} }); } }, client: { user: { id: 'B' } },
    mentions: { users: { size: 0 }, roles: { size: 0 } }, delete: jest.fn(async () => {}), _sent: sent, ...extra,
  };
}
beforeEach(() => { mockRules = []; mockCfg = {}; _strikes.clear(); mockTimeout.mock.calls.length = 0; });

test('emoji_spam: يعدّ يونيكود ومخصّص، وتحت العتبة يمر', () => {
  const r = rule('emoji_spam', { threshold: 5 });
  expect(_checks.checkEmojiSpam('😀😀😀😀', r, 'en')).toBeNull();
  expect(_checks.checkEmojiSpam('😀😀😀<:aa:123456789012345678><a:bb:123456789012345679>', r, 'en')).toBeTruthy();
});
test('zalgo_text: تراكب علامات لاتينية يُحجب، والتشكيل العربي لا', () => {
  const r = rule('zalgo_text', {});
  expect(_checks.checkZalgo('h\u0300\u0301\u0302\u0303\u0304ello', r, 'en')).toBeTruthy();
  expect(_checks.checkZalgo('بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ', r, 'en')).toBeNull();
  expect(_checks.checkZalgo('café résumé', r, 'en')).toBeNull();
});
test('newline_spam', () => {
  const r = rule('newline_spam', { threshold: 5 });
  expect(_checks.checkNewlineSpam('a\nb\nc', r, 'en')).toBeNull();
  expect(_checks.checkNewlineSpam('1\n2\n3\n4\n5', r, 'en')).toBeTruthy();
});
test('link_allowlist: النطاق المسموح وفروعه يمرّ، غيره يُحجب، ولا روابط = يمر', () => {
  const r = rule('link_allowlist', { allowedDomains: ['example.com', 'youtube.com'] });
  expect(_checks.checkLinkAllowlist('see https://www.youtube.com/watch?v=1', r, 'en')).toBeNull();
  expect(_checks.checkLinkAllowlist('https://docs.example.com/a', r, 'en')).toBeNull();
  expect(_checks.checkLinkAllowlist('https://evil.test/a', r, 'en')).toBeTruthy();
  expect(_checks.checkLinkAllowlist('https://notexample.com/a', r, 'en')).toBeTruthy();
  expect(_checks.checkLinkAllowlist('no links here', r, 'en')).toBeNull();
});
test('الرسالة المحذوفة وردّ التنبيه بلغة السيرفر (en)', async () => {
  mockRules = [rule('newline_spam', { threshold: 3 })];
  const m = msg('a\nb\nc');
  expect(await checkCustomAutomod(m)).toBe(true);
  expect(m._sent[0].content).toMatch(/your message was deleted/i);
});
test('تصعيد: عند بلوغ AUTOMOD_STRIKE_LIMIT يُمنح تايم آوت مرة واحدة ثم تُصفَّر العدّادات', async () => {
  mockRules = [rule('newline_spam', { threshold: 2 })];
  mockCfg = { AUTOMOD_STRIKE_LIMIT: 3, AUTOMOD_STRIKE_WINDOW_MIN: 10, AUTOMOD_STRIKE_TIMEOUT_MIN: 30 };
  await checkCustomAutomod(msg('a\nb')); await checkCustomAutomod(msg('a\nb'));
  expect(mockTimeout.mock.calls.length).toBe(0);
  await checkCustomAutomod(msg('a\nb'));
  expect(mockTimeout.mock.calls.length).toBe(1);
  expect(mockTimeout.mock.calls[0][3]).toBe('30m');
  await checkCustomAutomod(msg('a\nb'));
  expect(mockTimeout.mock.calls.length).toBe(1);
});
test('التصعيد معطّل افتراضياً (LIMIT=0) ولا يتكرر فوق قاعدة timeout أصلاً', async () => {
  mockRules = [rule('newline_spam', { threshold: 2 })];
  for (let i = 0; i < 6; i++) await checkCustomAutomod(msg('a\nb'));
  expect(mockTimeout.mock.calls.length).toBe(0);
  mockRules = [rule('newline_spam', { threshold: 2 }, 'timeout')]; mockCfg = { AUTOMOD_STRIKE_LIMIT: 1 };
  await checkCustomAutomod(msg('a\nb'));
  expect(mockTimeout.mock.calls.length).toBe(1); // من القاعدة نفسها فقط
});
