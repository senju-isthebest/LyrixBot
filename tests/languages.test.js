'use strict';
const fs = require('fs');
const path = require('path');
const {
  LANGUAGES, DISCORD_LOCALES, SUPPORTED_CODES, isRtl, matchAcceptLanguage, isSupported,
} = require('../utils/languages');
const { i18nMiddleware, translate } = require('../dashboard/middleware/i18n');

const dir = path.join(__dirname, '..', 'dashboard', 'locales');
const load = (c) => JSON.parse(fs.readFileSync(path.join(dir, `${c}.json`), 'utf8'));
const en = load('en');
const fingerprint = (s) => (String(s).match(/<[^>]+>|&[a-zA-Z]+;|&#\d+;|\{[^{}]+\}|%[sd]/g) || []).sort().join('|');

describe('سجل اللغات (utils/languages.js)', () => {
  test('رموز فريدة، والمطلوبة صراحةً موجودة', () => {
    expect(new Set(SUPPORTED_CODES).size).toBe(SUPPORTED_CODES.length);
    for (const c of ['en', 'ar', 'fr', 'es', 'de', 'zh-CN', 'zh-TW', 'ja', 'it']) expect(SUPPORTED_CODES).toContain(c);
  });
  test('كل رمز Discord مدعوم فعلاً ولا يتكرر بين لغتين', () => {
    const seen = new Set();
    for (const l of LANGUAGES) for (const d of l.discord) {
      expect(DISCORD_LOCALES.has(d)).toBe(true);
      expect(seen.has(d)).toBe(false);
      seen.add(d);
    }
  });
  test('RTL للعربية فقط', () => {
    expect(LANGUAGES.filter(l => l.rtl).map(l => l.code)).toEqual(['ar']);
    expect(isRtl('ar')).toBe(true);
    expect(isRtl('ja')).toBe(false);
  });
  test('matchAcceptLanguage', () => {
    expect(matchAcceptLanguage('es-MX,es;q=0.9,en;q=0.8')).toBe('es');
    expect(matchAcceptLanguage('zh-TW,zh;q=0.9')).toBe('zh-TW');
    expect(matchAcceptLanguage('zh-Hant-HK')).toBe('zh-TW');
    expect(matchAcceptLanguage('zh-CN')).toBe('zh-CN');
    expect(matchAcceptLanguage('zh')).toBe('zh-CN');
    expect(matchAcceptLanguage('pt-PT,pt;q=0.9')).toBe('pt');
    expect(matchAcceptLanguage('xx;q=1, de;q=0.5')).toBe('de');
    expect(matchAcceptLanguage('en;q=0, fr;q=0.2')).toBe('fr');
    expect(matchAcceptLanguage('sw')).toBeNull();
    expect(matchAcceptLanguage('')).toBeNull();
    expect(matchAcceptLanguage(undefined)).toBeNull();
  });
});

describe('ملفات ترجمة اللوحة', () => {
  test.each(SUPPORTED_CODES)('%s: ملف صالح، مفاتيحه ⊆ الإنجليزية، ولا قيم فارغة', (code) => {
    expect(fs.existsSync(path.join(dir, `${code}.json`))).toBe(true);
    const d = load(code);
    const unknown = Object.keys(d).filter(k => !(k in en));
    expect(unknown).toEqual([]);
    expect(Object.entries(d).filter(([, v]) => typeof v !== 'string' || !v.trim()).map(([k]) => k)).toEqual([]);
  });
  test.each(SUPPORTED_CODES)('%s: نفس وسوم HTML/الكيانات/placeholders للإنجليزية', (code) => {
    const d = load(code);
    const bad = Object.keys(d).filter(k => fingerprint(d[k]) !== fingerprint(en[k]));
    expect(bad).toEqual([]);
  });
  test('en/ar/fr كاملة ومتزامنة المفاتيح', () => {
    const k = Object.keys(en).sort();
    expect(Object.keys(load('ar')).sort()).toEqual(k);
    expect(Object.keys(load('fr')).sort()).toEqual(k);
  });
  test.each(SUPPORTED_CODES.filter(c => !['en', 'ar', 'fr'].includes(c)))('%s: يغطي هيكل اللوحة الأساسي (التنقل/الثيمات/الأخطاء)', (code) => {
    const d = load(code);
    for (const k of ['nav.home', 'nav.login', 'nav.logout', 'theme.light', 'a11y.languageSelect', 'common.save', 'errors.404.text']) expect(d[k]).toBeTruthy();
    // ترجمة فعلية لا نسخ من الإنجليزية
    expect(d['common.save']).not.toBe(en['common.save']);
  });
});

describe('i18nMiddleware (حقيقي)', () => {
  const run = (query, session = {}, headers = {}) => {
    const req = { query, session, headers };
    const res = { locals: {} };
    i18nMiddleware(req, res, () => {});
    return { req, res };
  };
  test('?lang=zh-TW يُحفظ بالجلسة ويُظهر الاتجاه LTR', () => {
    const { req, res } = run({ lang: 'zh-TW' });
    expect(req.session.lang).toBe('zh-TW');
    expect(res.locals.dir).toBe('ltr');
    expect(res.locals.t('nav.home')).toBe('首頁');
    expect(res.locals.languageNames['ja']).toBe('日本語');
    expect(res.locals.supportedLangs).toEqual(SUPPORTED_CODES);
  });
  test('العربية RTL، ولغة غير مدعومة تُرفض ولا تُحفظ', () => {
    expect(run({ lang: 'ar' }).res.locals.dir).toBe('rtl');
    const { req, res } = run({ lang: '../../etc/passwd' });
    expect(req.session.lang).toBeUndefined();
    expect(res.locals.lang).toBe('en');
    expect(isSupported('xx')).toBe(false);
  });
  test('Accept-Language للعرض فقط ولا يُحفظ بالجلسة؛ والجلسة تتقدم عليه', () => {
    const a = run({}, {}, { 'accept-language': 'ja,en;q=0.5' });
    expect(a.res.locals.lang).toBe('ja');
    expect(a.req.session.lang).toBeUndefined();
    expect(run({}, { lang: 'de' }, { 'accept-language': 'ja' }).res.locals.lang).toBe('de');
    expect(run({}, {}, {}).res.locals.lang).toBe('en');
  });
  test('مفتاح ناقص بلغة جزئية يسقط على الإنجليزية ثم على اسم المفتاح', () => {
    const missing = Object.keys(en).find(k => !(k in load('es')));
    expect(translate('es', missing)).toBe(en[missing]);
    expect(translate('es', 'no.such.key')).toBe('no.such.key');
  });
});

describe('منتقي اللغة في العروض', () => {
  const ejs = require('ejs');
  test('login.ejs يعرض الأسماء الأصلية ويُسمّي القائمة للقارئ الشاشي', async () => {
    const t = (k) => translate('ja', k);
    const html = await ejs.renderFile(path.join(__dirname, '..', 'dashboard', 'views', 'auth', 'login.ejs'), {
      lang: 'ja', dir: 'ltr', t, supportedLangs: SUPPORTED_CODES, languageNames: Object.fromEntries(LANGUAGES.map(l => [l.code, l.native])), csrfToken: 'x', title: 'Login',
    });
    for (const l of LANGUAGES) expect(html).toContain(`>${l.native}</option>`);
    expect(html).toContain('<option value="ja" lang="ja" selected>');
    expect(html).toContain(`aria-label="${translate('ja', 'a11y.languageSelect')}"`);
  });
});
