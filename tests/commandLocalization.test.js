'use strict';
const fs = require('fs');
const path = require('path');
const { collectCommandData } = require('../utils/commandRegistry');
const { LANGUAGES } = require('../utils/languages');
const L = require('../utils/commandLocalization');

const CMD_DIR = path.join(__dirname, '..', 'commands');
const warnings = [];
const commands = collectCommandData(CMD_DIR, (f, m) => warnings.push(`${f}: ${m}`));
const raw = collectCommandData(CMD_DIR, () => {}, { localize: false });
const paths = {};
for (const c of raw) (function walk(n, p) { paths[p.join('.')] = n.description; (n.options || []).forEach(o => walk(o, [...p, o.name])); })(c, [c.name]);

// مفاتيح الخيارات: "<مسار الخيار>#<value>" (تُترجم name فقط)
const choiceKeys = new Set();
for (const c of raw) (function walk(n, p) { (n.choices || []).forEach(ch => choiceKeys.add(`${p.join('.')}#${ch.value}`)); (n.options || []).forEach(o => walk(o, [...p, o.name])); })(c, [c.name]);

const langs = LANGUAGES.filter(l => l.discord.length);

describe('تعريب أوامر السلاش — الأوامر الحقيقية', () => {
  test('لا تحذيرات: كل ترجمة صالحة حسب قواعد Discord', () => { expect(warnings).toEqual([]); });
  test('الأمر بلا تعريب عند localize:false (التعريب إضافة لا تعديل)', () => {
    expect(JSON.stringify(raw)).not.toMatch(/_localizations/);
  });
  test.each(langs.map(l => l.code))('%s: لكل الأوامر العليا وصف مترجم صالح ويحفظ الإيموجي الأصلي', (code) => {
    const lang = langs.find(l => l.code === code);
    for (const cmd of commands) {
      for (const locale of lang.discord) {
        const d = cmd.description_localizations?.[locale];
        expect(typeof d).toBe('string');
        expect([...d].length).toBeLessThanOrEqual(100);
        const srcEmoji = (cmd.description.match(/^(?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*\s*)+/u) || [''])[0].trim();
        const dstEmoji = (d.match(/^(?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*\s*)+/u) || [''])[0].trim();
        expect(dstEmoji).toBe(srcEmoji);
      }
    }
  });
  test('مفاتيح ملفات الأوامر كلها مسارات حقيقية (لا أخطاء إملائية معلّقة)', () => {
    for (const l of langs) {
      const f = path.join(L.LOCALES_DIR, `${l.code}.json`);
      if (!fs.existsSync(f)) continue;
      const orphan = Object.keys(JSON.parse(fs.readFileSync(f, 'utf8'))).filter(k => !(k in paths) && !choiceKeys.has(k));
      expect({ lang: l.code, orphan }).toEqual({ lang: l.code, orphan: [] });
    }
  });
  test('الإنجليزية تغطي كل الخيارات (choices) وتظهر في الأمر المُعرَّب', () => {
    const en = JSON.parse(fs.readFileSync(path.join(L.LOCALES_DIR, 'en.json'), 'utf8'));
    expect([...choiceKeys].filter(k => !(en[k] && en[k].name))).toEqual([]);
    const walkC = (n) => { (n.choices || []).forEach(ch => expect(ch.name_localizations?.['en-US']).toBeTruthy()); (n.options || []).forEach(walkC); };
    commands.forEach(walkC);
  });
  test('الإنجليزية تغطي كل الأوامر والأوامر الفرعية والخيارات', () => {
    const en = JSON.parse(fs.readFileSync(path.join(L.LOCALES_DIR, 'en.json'), 'utf8'));
    expect(Object.keys(paths).filter(p => !(p in en))).toEqual([]);
    const walkAll = (n) => { expect(n.description_localizations?.['en-US']).toBeTruthy(); (n.options || []).forEach(walkAll); };
    commands.forEach(walkAll);
  });
  test('حجم كل أمر بعد التعريب ضمن حد Discord (8000)', () => {
    for (const c of commands) expect(L.sizeOf(c)).toBeLessThan(L.MAX_COMMAND_CHARS);
  });
  test('اسم الأمر الأصلي لم يتغير وعدد الأوامر كما هو', () => {
    expect(commands.map(c => c.name)).toEqual(raw.map(c => c.name));
  });
});

describe('localizeCommand — وحدة التحقق', () => {
  const base = () => ({ name: 'ban', description: '🔨 حظر', options: [{ name: 'user', type: 6, description: 'العضو' }] });
  const loc = (entries) => ({ es: entries, de: {} });

  test('يطبّق الوصف ويضيف الإيموجي الأصلي وrmz es-ES وes-419', () => {
    const w = [];
    const out = L.localizeCommand(base(), { es: { ban: { description: 'Banear' }, 'ban.user': { description: 'El miembro' } } }, m => w.push(m));
    expect(w).toEqual([]);
    expect(out.description_localizations).toEqual({ 'es-ES': '🔨 Banear', 'es-419': '🔨 Banear' });
    expect(out.options[0].description_localizations['es-ES']).toBe('El miembro');
  });
  test('يُسقط الوصف الفارغ أو الأطول من 100 ويحذّر — دون كسر البقية', () => {
    const w = [];
    const out = L.localizeCommand(base(), { es: { ban: { description: 'x'.repeat(101) }, 'ban.user': { description: 'ok' } } }, m => w.push(m));
    expect(w.length).toBe(2); // es-ES و es-419
    expect(out.description_localizations).toBeUndefined();
    expect(out.options[0].description_localizations['es-ES']).toBe('ok');
    const w2 = [];
    L.localizeCommand(base(), { es: { ban: { description: '🔨   ' } } }, m => w2.push(m));
    expect(w2.length).toBe(2);
  });
  test('أسماء الترجمة: تقبل الصالح (صيني/ياباني/لاتيني) وترفض الحروف الكبيرة والمسافات والمكرر', () => {
    expect(L.validName('封禁')).toBe(true);
    expect(L.validName('バン')).toBe(true);
    expect(L.validName('prohibir')).toBe(true);
    expect(L.validName('Prohibir')).toBe(false);
    expect(L.validName('a b')).toBe(false);
    expect(L.validName('')).toBe(false);
    expect(L.validName('x'.repeat(33))).toBe(false);
    const w = [];
    const cmd = { name: 'c', description: 'd', options: [{ name: 'a', type: 3, description: 'a' }, { name: 'b', type: 3, description: 'b' }] };
    const out = L.localizeCommand(cmd, { ja: { 'c.a': { name: 'もじ' }, 'c.b': { name: 'もじ' } } }, m => w.push(m));
    expect(out.options[0].name_localizations).toEqual({ ja: 'もじ' });
    expect(out.options[1].name_localizations).toBeUndefined();
    expect(w.some(m => /مكرر/.test(m))).toBe(true);
  });
  test('اسم أمر مترجم مكرر بين أمرين يُسقط الثاني (localizeCommands)', () => {
    const w = [];
    const out = L.localizeCommands([{ name: 'a', description: 'x' }, { name: 'b', description: 'y' }], { ja: { a: { name: 'おなじ' }, b: { name: 'おなじ' } } }, m => w.push(m));
    expect(out[0].name_localizations).toEqual({ ja: 'おなじ' });
    expect(out[1].name_localizations).toBeUndefined();
    expect(w.length).toBe(1);
  });
  test('الأمر الذي يتجاوز 8000 حرف بعد التعريب تُسقَط ترجماته كلها (لا يُرفض الـPUT)', () => {
    const big = { name: 'big', description: 'd', options: Array.from({ length: 25 }, (_, i) => ({ name: `o${i}`, type: 3, description: 'x'.repeat(100) })) };
    const entries = { big: { description: 'y'.repeat(100) } };
    big.options.forEach(o => { entries[`big.${o.name}`] = { description: 'z'.repeat(100) }; });
    const w = [];
    const out = L.localizeCommand(big, { ja: entries, es: entries, de: entries, it: entries, ko: entries, ru: entries, tr: entries, pt: entries, id: entries, hi: entries, fr: entries, en: entries, 'zh-CN': entries, 'zh-TW': entries }, m => w.push(m));
    expect(L.sizeOf(out)).toBeLessThan(L.MAX_COMMAND_CHARS);
    expect(w.some(m => /يتجاوز/.test(m))).toBe(true);
    expect(JSON.stringify(out)).not.toMatch(/_localizations/);
  });
});
