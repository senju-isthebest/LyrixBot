'use strict';
const { protect, restore, translateProtected, fillDictionary, collectCommandSources } = require('../scripts/translate-locales');
const path = require('path');

describe('translate-locales: حماية العناصر الحرفية', () => {
  const sample = 'Open <a href="/admin">Admin</a> &amp; use {userId} with `code` and %s';
  test('protect/restore ذهاباً وإياباً', () => {
    const { masked, tokens } = protect(sample);
    expect(masked).not.toMatch(/[<>{}`%&]/);
    expect(restore(masked, tokens)).toBe(sample);
  });
  test('restore يعيد null إن فقدت الترجمة رمزاً أو كرّرته', () => {
    const { masked, tokens } = protect(sample);
    expect(restore(masked.replace('XQ0QX', ''), tokens)).toBeNull();
    expect(restore(masked + ' XQ0QX', tokens)).toBeNull();
  });
  test('restore يتسامح مع مسافات يضيفها المترجم داخل الرمز', () => {
    const { tokens } = protect('a {x} b');
    expect(restore('un XQ 0 QX b', tokens)).toBe('un {x} b');
  });
  test('translateProtected يرفض الترجمة التي أتلفت العناصر', async () => {
    expect(await translateProtected('hi {name}', async () => 'hola', 'es')).toBeNull();
    expect(await translateProtected('hi {name}', async (t) => t.replace('hi', 'hola'), 'es')).toBe('hola {name}');
  });
});

describe('fillDictionary', () => {
  const fake = async (t, lang) => ({ translated: `[${lang}] ${t}` });
  test('لا يستبدل ترجمة موجودة ويرتّب حسب المصدر', async () => {
    const r = await fillDictionary({ source: { a: 'A', b: 'B', c: 'C' }, target: { c: 'مترجم يدوياً', b: 'keep' }, translateFn: fake, targetLang: 'es' });
    expect(r.dict).toEqual({ a: '[es] A', b: 'keep', c: 'مترجم يدوياً' });
    expect(Object.keys(r.dict)).toEqual(['a', 'b', 'c']);
    expect(r.added).toBe(1);
  });
  test('يحترم limit ويتجاوز الأخطاء والترجمات التالفة دون إيقاف التشغيل', async () => {
    const flaky = async (t) => { if (t.includes('boom')) throw new Error('net'); return 'x'; };
    const r = await fillDictionary({ source: { a: 'boom', b: 'ok {p}', c: 'fine', d: 'later', e: 'beyond the limit' }, target: {}, translateFn: flaky, targetLang: 'ja', limit: 2 });
    expect(r.skipped.length).toBe(2); // boom (خطأ) و ok {p} (فقد العنصر)
    expect(r.dict).toEqual({ c: 'x', d: 'x' }); // limit=2 ترجمة ناجحة ثم توقف (e لم يُترجم)
    expect(r.added).toBe(2);
  });
});

test('collectCommandSources يغطي الأوامر والفرعية والخيارات الحقيقية', () => {
  const s = collectCommandSources(path.join(__dirname, '..', 'commands'));
  expect(s.ban).toBeTruthy();
  expect(s['absence.set']).toBeTruthy();
  expect(s['settings.language']).toBeTruthy(); // F.3: /settings language (+1 فرعي) وخياره language (+1 خيار)
  expect(Object.keys(s).length).toBe(72 + 81 + 157);
});
