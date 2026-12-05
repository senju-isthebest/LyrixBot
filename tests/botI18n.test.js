'use strict';
const fs = require('fs');
const path = require('path');

let mockLang = 'ar';
let mockUserLang = null;
jest.mock('../utils/configResolver', () => ({ getConfig: (_g, key) => (key === 'BOT_LANGUAGE' ? mockLang : undefined) }));
jest.mock('../utils/database', () => ({ getUserBotLanguage: (u, g) => (u === 'U1' && g === 'G1' ? mockUserLang : null) }));
const { botT, resolveBotLang, fromDiscordLocale, loadCatalog } = require('../utils/botI18n');

const ROOT = path.join(__dirname, '..');
beforeEach(() => { mockLang = 'ar'; mockUserLang = null; });

describe('resolveBotLang', () => {
  test('الافتراضي ar يحافظ على السلوك التاريخي حتى لو لغة المستخدم فرنسية', () => {
    expect(resolveBotLang({ guildId: '1', locale: 'fr' })).toBe('ar');
  });
  test('لغة صريحة تفرض نفسها على كل المستخدمين', () => {
    mockLang = 'fr';
    expect(resolveBotLang({ guildId: '1', locale: 'ja' })).toBe('fr');
  });
  test("'auto' يتبع interaction.locale ثم guildLocale ثم en", () => {
    mockLang = 'auto';
    expect(resolveBotLang({ guildId: '1', locale: 'pt-BR' })).toBe('pt');
    expect(resolveBotLang({ guildId: '1', locale: 'xx', guildLocale: 'de' })).toBe('de');
    expect(resolveBotLang({ guildId: '1', locale: 'xx' })).toBe('en');
  });
  test('قيمة إعداد غير معروفة لا تكسر شيئاً (⇒ ar)', () => {
    mockLang = 'klingon';
    expect(resolveBotLang({ guildId: '1' })).toBe('ar');
  });
  test('رمز لغة مباشر ومعرّف سيرفر نصي', () => {
    expect(resolveBotLang('fr')).toBe('fr');
    mockLang = 'en';
    expect(resolveBotLang('123456789012345678')).toBe('en');
  });
  test('fromDiscordLocale: zh-CN/zh-TW صريحتان، وzh غير معروف لا يُخمَّن', () => {
    expect(fromDiscordLocale('zh-TW')).toBe('zh-TW');
    expect(fromDiscordLocale('zh-HK')).toBeNull();
    expect(fromDiscordLocale('en-GB')).toBe('en');
  });
});

describe('تفضيل العضو الشخصي', () => {
  const ctx = { guildId: 'G1', user: { id: 'U1' }, locale: 'ja' };
  test('يغلب إعداد السيرفر الصريح و auto', () => {
    mockUserLang = 'de';
    mockLang = 'fr'; expect(resolveBotLang(ctx)).toBe('de');
    mockLang = 'auto'; expect(resolveBotLang(ctx)).toBe('de');
  });
  test('عضو آخر أو سيرفر آخر لا يتأثر (عزل السيرفرات)', () => {
    mockUserLang = 'de';
    expect(resolveBotLang({ guildId: 'G2', user: { id: 'U1' } })).toBe('ar');
    expect(resolveBotLang({ guildId: 'G1', user: { id: 'U2' } })).toBe('ar');
  });
  test('قيمة محفوظة غير مدعومة تُتجاهل', () => {
    mockUserLang = 'klingon';
    mockLang = 'fr'; expect(resolveBotLang(ctx)).toBe('fr');
  });
});

describe('botT', () => {
  test('يترجم ويستبدل المتغيرات', () => {
    expect(botT('en', 'case.notFound', { number: 7 })).toBe("❌ I couldn't find case #7.");
    expect(botT('ar', 'case.notFound', { number: 7 })).toContain('#7');
  });
  test('لغة بلا كتالوج تسقط على الإنجليزية، ومفتاح مجهول يرجع اسمه', () => {
    expect(botT('ja', 'case.recentEmpty')).toBe(botT('en', 'case.recentEmpty'));
    expect(botT('en', 'no.such.key')).toBe('no.such.key');
  });
  test('متغير ناقص يبقى placeholder ظاهراً بدل undefined', () => {
    expect(botT('en', 'case.total', {})).toBe('Total: {count}');
  });
});

describe('الكتالوجات', () => {
  const dir = path.join(ROOT, 'utils/botLocales');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
  const ar = loadCatalog('ar');
  test('ar كامل (هو المصدر الأصلي) وكل لغة أخرى مجموعة جزئية منه', () => {
    for (const f of files) {
      const cat = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      for (const k of Object.keys(cat)) expect(ar[k]).toBeDefined();
    }
  });
  test('كل ترجمة تحتفظ بنفس {placeholders} للأصل العربي', () => {
    const ph = s => (s.match(/\{\w+\}/g) || []).sort().join(',');
    for (const f of files) {
      const cat = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      for (const [k, v] of Object.entries(cat)) expect([f, k, ph(v)]).toEqual([f, k, ph(ar[k])]);
    }
  });
  test('/case: لا نص عربي حرفي خارج تعريف السلاش والتعليقات', () => {
    const src = fs.readFileSync(path.join(ROOT, 'commands/case.js'), 'utf8').split('\n');
    const bad = src.filter(l => /[\u0600-\u06FF]/.test(l) && !/^\s*\/\//.test(l) && !/\.setDescription\(/.test(l));
    expect(bad).toEqual([]);
  });
});
