const fs = require('fs');
const path = require('path');
const Core = require('../dashboard/public/js/appearance-core.js');
const css = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'public', 'css', 'style.css'), 'utf8');
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h) => Core.luminance(rgb(h));
const cr = (a, b) => Core.contrast(lum(a), lum(b));

function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const randHex = (r) => '#' + [0, 0, 0].map(() => Math.floor(r() * 256).toString(16).padStart(2, '0')).join('');

describe('sanitizeCustom', () => {
  test('hex صارم، غير الصالح يرجع للافتراضي، لا تسرّب مفاتيح', () => {
    expect(Core.sanitizeCustom({ bg: '#ABCDEF', text: 'red', accent1: 'javascript:1', accent2: '#12345', x: 1 }))
      .toEqual({ bg: '#abcdef', text: Core.CUSTOM_DEFAULT.text, accent1: Core.CUSTOM_DEFAULT.accent1, accent2: Core.CUSTOM_DEFAULT.accent2 });
    expect(Core.sanitizeCustom(null)).toEqual({ ...Core.CUSTOM_DEFAULT });
    expect(Core.sanitizeCustom([1])).toEqual({ ...Core.CUSTOM_DEFAULT });
    expect(Core.sanitizeCustom({ bg: '#fff; background:url(x)' }).bg).toBe(Core.CUSTOM_DEFAULT.bg);
  });
});

describe('deriveCustomTokens: تباين مضمون', () => {
  const TOKENS = ['--bg-0', '--bg-1', '--glass-bg', '--glass-border', '--accent-1', '--accent-2', '--accent-3', '--success', '--warning', '--danger', '--text-1', '--text-2', '--glow', '--hairline', '--hover-tint', '--on-accent-text', '--notice-info-text', '--notice-warn-text', '--notice-crit-text'];
  test('يعطي كل التوكنات الـ19 + قيم آمنة التنسيق فقط', () => {
    const { tokens } = Core.deriveCustomTokens({ bg: '#123456', text: '#abcdef', accent1: '#ff0000', accent2: '#00ff00' });
    for (const k of TOKENS) expect(tokens[k]).toBeTruthy();
    for (const v of Object.values(tokens)) expect(v).toMatch(/^(#[0-9a-f]{6}|rgba\([\d, .]+\)|0 0 \d+px rgba\([\d, .]+\))$/);
  });
  test('800 تركيبة عشوائية + حالات متطرفة: نص ≥7، ثانوي ≥4.5، نص الأزرار ≥4.5 على الطرفين', () => {
    const r = mulberry(42);
    const cases = [];
    for (let i = 0; i < 800; i++) cases.push({ bg: randHex(r), text: randHex(r), accent1: randHex(r), accent2: randHex(r) });
    for (const bg of ['#000000', '#ffffff', '#808080', '#7f7f7f']) for (const a of ['#000000', '#ffffff', '#ffff00', '#00ffff', '#808080']) cases.push({ bg, text: bg, accent1: a, accent2: a });
    let bgFail = 0;
    for (const c of cases) {
      const { tokens: t } = Core.deriveCustomTokens(c);
      expect(cr(t['--text-1'], t['--bg-0'])).toBeGreaterThanOrEqual(7);
      expect(cr(t['--text-1'], t['--bg-1'])).toBeGreaterThanOrEqual(7);
      expect(cr(t['--text-2'], t['--bg-0'])).toBeGreaterThanOrEqual(4.5);
      expect(cr(t['--text-2'], t['--bg-1'])).toBeGreaterThanOrEqual(4.5);
      expect(cr(t['--accent-1'], t['--on-accent-text'])).toBeGreaterThanOrEqual(4.5);
      expect(cr(t['--btn-end'], t['--on-accent-text'])).toBeGreaterThanOrEqual(4.5);
      if (cr(t['--accent-1'], t['--bg-0']) < 3) bgFail++;
    }
    expect(bgFail / cases.length).toBeLessThan(0.02);
  });
  test('خلفية فاتحة ⇒ light=true وألوان الحالة الداكنة', () => {
    const l = Core.deriveCustomTokens({ ...Core.CUSTOM_DEFAULT, bg: '#f5f5fa', text: '#222222' });
    expect(l.light).toBe(true); expect(l.tokens['--success']).toBe('#11845a');
    expect(Core.deriveCustomTokens(Core.CUSTOM_DEFAULT).light).toBe(false);
  });
  test('النص المختار يُحترم متى كان مقروءاً', () => {
    expect(Core.deriveCustomTokens({ bg: '#000000', text: '#ffffff', accent1: '#7f5af0', accent2: '#2cb1ff' }).tokens['--text-1']).toBe('#ffffff');
  });
});

describe('المواسم', () => {
  const H = (month, day) => () => ({ month, day });
  test('off لا يُنتج موسماً أبداً', () => { expect(Core.seasonFor(new Date('2026-12-31T12:00:00'), 'off')).toBeNull(); });
  test('رمضان/العيد/هالوين/رأس السنة', () => {
    expect(Core.seasonFor(new Date('2026-03-01T12:00:00'), 'auto', H(9, 10))).toBe('ramadan');
    expect(Core.seasonFor(new Date('2026-03-21T12:00:00'), 'auto', H(10, 2))).toBe('eid');
    expect(Core.seasonFor(new Date('2026-05-27T12:00:00'), 'auto', H(12, 10))).toBe('eid');
    expect(Core.seasonFor(new Date('2026-10-31T12:00:00'), 'auto', H(4, 1))).toBe('halloween');
    expect(Core.seasonFor(new Date('2026-12-31T12:00:00'), 'auto', H(7, 1))).toBe('newyear');
    expect(Core.seasonFor(new Date('2027-01-02T12:00:00'), 'auto', H(7, 1))).toBe('newyear');
    expect(Core.seasonFor(new Date('2026-06-15T12:00:00'), 'auto', H(1, 1))).toBeNull();
    expect(Core.seasonFor(new Date('invalid'), 'auto')).toBeNull();
  });
  test('مزوّد هجري يرمي ⇒ لا انهيار', () => { expect(Core.seasonFor(new Date('2026-06-15T12:00:00'), 'auto', () => { throw new Error('x'); })).toBeNull(); });
  test('Intl الحقيقي يعطي رمضان 2026 (حوالي 18 فبراير – 19 مارس)', () => {
    expect(Core.seasonFor(new Date('2026-03-01T12:00:00'), 'auto')).toBe('ramadan');
  });
  test('كل ألوان المواسم ≥4.5:1 مع نص الزر', () => {
    for (const s of Core.SEASONS) {
      const m = new RegExp(`:root\\[data-season="${s}"\\]\\s*\\{([^}]*)\\}`).exec(css);
      expect(m).toBeTruthy();
      const g = (k) => new RegExp(`${k}:\\s*(#[0-9a-fA-F]{6})`).exec(m[1])[1];
      expect(cr(g('--accent-1'), g('--on-accent-text'))).toBeGreaterThanOrEqual(4.5);
      expect(cr(g('--btn-end'), g('--on-accent-text'))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('كثافة + ربط', () => {
  test('كل كثافة (غير الافتراضية) لها قواعد CSS؛ الافتراضية بلا قواعد', () => {
    expect(css).toContain(':root[data-density="compact"] .card');
    expect(css).toContain(':root[data-density="spacious"] .card');
    expect(css).not.toContain(':root[data-density="comfortable"]');
  });
  test('sanitize يقبل القيم الصالحة فقط', () => {
    expect(Core.sanitize({ density: 'compact' }).density).toBe('compact');
    expect(Core.sanitize({ density: 'x' }).density).toBe('comfortable');
    expect(Core.sanitize({ seasonal: 'auto' }).seasonal).toBe('auto');
    expect(Core.sanitize({ seasonal: 1 }).seasonal).toBe('off');
  });
  test('theme.js يطبّق data-density/data-season ويمسح التوكنات inline لغير المخصص', () => {
    const t = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'public', 'js', 'theme.js'), 'utf8');
    expect(t).toContain("'data-density'"); expect(t).toContain("'data-season'"); expect(t).toContain('deriveCustomTokens'); expect(t).toContain('removeProperty');
    expect(t).toContain("'custom'");
  });
  test('الانتقالات: view-transition مغلّف بـ no-preference ويُلغى مع الحركة off/subtle', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{ @view-transition \{ navigation: auto; \} \}/);
    expect(css).toContain(':root[data-anim="off"]::view-transition-group(*)');
  });
});
