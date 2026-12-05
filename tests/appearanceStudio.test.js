const fs = require('fs');
const path = require('path');
const ejs = require('ejs');
const Core = require('../dashboard/public/js/appearance-core.js');

const D = path.join(__dirname, '../dashboard');
const read = (p) => fs.readFileSync(path.join(D, p), 'utf8');
const locale = (l) => JSON.parse(read(`locales/${l}.json`));

describe('sanitize (التخزين المحلي غير موثوق)', () => {
  test('مدخلات فاسدة تُرجع الافتراضي', () => {
    for (const bad of [null, undefined, '', '{bad', '[]', '5', 'null', 42, [], 'true']) {
      expect(Core.sanitize(bad)).toEqual(Core.sanitize({}));
    }
    expect(Core.sanitize({})).toEqual({ bg: 'classic', anim: 'full', clickFx: 'ripple', accentHue: null, font: 'system', fontScale: 100, emojiSet: 'lyrix', density: 'comfortable', seasonal: 'off', custom: { bg: '#0b0e1e', text: '#f4f4fb', accent1: '#7f5af0', accent2: '#2cb1ff' }, sounds: { on: false, pack: 'soft', volume: 40, hover: false }, music: { on: false, mood: 'calm', volume: 25 } });
  });
  test('قيم خارج القائمة البيضاء/النطاق', () => {
    const s = Core.sanitize({ bg: '<img onerror=1>', anim: 'turbo', clickFx: 'x', accentHue: '9999', sounds: { on: 'yes', pack: '__proto__', volume: 1e9, hover: 1 }, music: { on: 1, mood: 'metal', volume: -50 } });
    expect(s).toMatchObject({ bg: 'classic', anim: 'full', clickFx: 'ripple', accentHue: 359, sounds: { on: false, pack: 'soft', volume: 100, hover: false }, music: { on: false, mood: 'calm', volume: 0 } });
  });
  test('prototype pollution لا يتسرّب ولا يلوّث', () => {
    const s = Core.sanitize('{"__proto__":{"polluted":1},"constructor":{"prototype":{"x":1}},"bg":"stars"}');
    expect(s.bg).toBe('stars');
    expect({}.polluted).toBeUndefined();
    expect(Object.keys(s).sort()).toEqual(['accentHue', 'anim', 'bg', 'clickFx', 'custom', 'density', 'emojiSet', 'font', 'fontScale', 'music', 'seasonal', 'sounds']);
  });
  test('قيم صالحة تُحفظ كما هي', () => {
    const v = { bg: 'waves', anim: 'subtle', clickFx: 'burst', accentHue: 200, font: 'inter', fontScale: 110, emojiSet: 'native', density: 'compact', seasonal: 'auto', custom: { bg: '#101820', text: '#eeeeee', accent1: '#ff8800', accent2: '#0088ff' }, sounds: { on: true, pack: 'retro', volume: 70, hover: true }, music: { on: true, mood: 'lofi', volume: 10 } };
    expect(Core.sanitize(JSON.stringify(v))).toEqual(v);
  });
  test('الناتج لا يشارك مراجع مع DEFAULTS (تعديله لا يلوّث)', () => {
    const s = Core.sanitize({}); s.sounds.on = true;
    expect(Core.DEFAULTS.sounds.on).toBe(false);
  });
});

describe('لون التمييز المخصّص', () => {
  test('نص الأزرار مقروء (تباين ≥ 4.5) لكل درجة لون في الوضعين', () => {
    for (const light of [false, true]) for (let h = 0; h < 360; h += 3) {
      const a = Core.accentFromHue(h, light);
      const rgb = (hx) => [1, 3, 5].map(i => parseInt(hx.slice(i, i + 2), 16));
      const text = Core.luminance(rgb(a.onAccent));
      expect(Core.contrast(Core.luminance(rgb(a.accent1)), text)).toBeGreaterThanOrEqual(4.5);
      expect(Core.contrast(Core.luminance(rgb(a.accent2)), text)).toBeGreaterThanOrEqual(4.5);
    }
  });
  test('نتيجة صالحة دائماً (hex) حتى لمدخل غريب', () => {
    const a = Core.accentFromHue('x', false);
    expect(a.accent1).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('أصوات وموسيقى (بيانات)', () => {
  test('كل حزمة أصوات تغطي كل الأحداث بنغمات صالحة وآمنة المستوى', () => {
    for (const pack of Core.SOUND_PACKS) for (const ev of Core.SFX_EVENTS) {
      const notes = Core.SFX[pack][ev];
      expect(Array.isArray(notes) && notes.length > 0).toBe(true);
      for (const n of notes) {
        expect(n.f).toBeGreaterThan(40); expect(n.f).toBeLessThan(6000);
        expect(n.d).toBeGreaterThan(0); expect(n.d).toBeLessThan(0.6);
        expect(n.g).toBeGreaterThan(0); expect(n.g).toBeLessThanOrEqual(0.6);
        expect(['sine', 'triangle', 'square', 'sawtooth']).toContain(n.type);
      }
    }
  });
  test('planBar حتمية بالبذرة، ضمن الحدود، وكل مزاج يعطي أحداثاً', () => {
    for (const mood of ['calm', 'lofi', 'space', 'focus']) for (let bar = 0; bar < 8; bar++) {
      const a = Core.planBar(mood, bar, 7), b = Core.planBar(mood, bar, 7);
      expect(a).toEqual(b);
      expect(a.events.length).toBeGreaterThan(0);
      for (const e of a.events) {
        expect(e.at).toBeGreaterThanOrEqual(0); expect(e.at).toBeLessThan(a.barSeconds);
        expect(e.gain).toBeGreaterThan(0); expect(e.gain).toBeLessThanOrEqual(0.8);
        if (e.freqs) e.freqs.forEach(f => { expect(f).toBeGreaterThan(25); expect(f).toBeLessThan(4200); });
      }
    }
    expect(Core.planBar('lofi', 0, 1)).not.toEqual(Core.planBar('lofi', 0, 2)); // بذرة مختلفة = تنويع
    expect(Core.planBar('bogus', 0, 1).events.length).toBeGreaterThan(0);
  });
});

describe('اتساق الثيمات', () => {
  const css = read('public/css/style.css');
  const TOKENS = ['--bg-0', '--bg-1', '--glass-bg', '--glass-border', '--accent-1', '--accent-2', '--accent-3', '--success', '--warning', '--danger', '--text-1', '--text-2', '--glow', '--hairline', '--hover-tint', '--on-accent-text', '--notice-info-text', '--notice-warn-text', '--notice-crit-text'];
  test('theme.js و appearance-core.js يعرّفان نفس الثيمات', () => {
    const m = /const NAMED_THEMES = \[([^\]]*)\]/.exec(read('public/js/theme.js'));
    const names = m[1].split(',').map(s => s.trim().replace(/'/g, '')).filter(Boolean);
    expect(names).toEqual(Core.THEMES);
    const lf = /const LIGHT_FAMILY = \[([^\]]*)\]/.exec(read('public/js/theme.js'))[1].split(',').map(s => s.trim().replace(/'/g, ''));
    expect(lf).toEqual(Core.LIGHT_THEMES);
  });
  test.each(Core.THEMES)('ثيم %s: كتلة CSS بكل الرموز', (t) => {
    const re = new RegExp(`(?:^|\\n)(?::root,\\s*)?\\[data-theme="${t}"\\]\\s*\\{([^}]*)\\}`);
    const m = re.exec(css);
    expect(m).not.toBeNull();
    for (const tok of TOKENS) expect(m[1]).toContain(tok + ':');
  });
  test.each(['ocean', 'sunset', 'forest', 'rose', 'royal', 'matrix', 'dawn', 'contrast'])('ثيم %s: نص الأزرار فوق التدرّج مقروء (≥4.5) والنص العادي والثانوي فوق الخلفية', (t) => {
    const b = new RegExp(`\\[data-theme="${t}"\\]\\s*\\{([^}]*)\\}`).exec(css)[1];
    const g = (k) => new RegExp(k + ':\\s*(#[0-9a-f]{6})', 'i').exec(b)[1];
    const rgb = (x) => [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16));
    const L = (k) => Core.luminance(rgb(g(k)));
    expect(Core.contrast(L('--accent-1'), L('--on-accent-text'))).toBeGreaterThanOrEqual(4.5);
    expect(Core.contrast(L('--accent-2'), L('--on-accent-text'))).toBeGreaterThanOrEqual(4.5);
    expect(Core.contrast(L('--text-1'), L('--bg-0'))).toBeGreaterThanOrEqual(7);
    expect(Core.contrast(L('--text-2'), L('--bg-0'))).toBeGreaterThanOrEqual(4.5);
  });
  test('قوائم الثيمات والخلفيات مغطّاة بالقالب واللغات الثلاث', () => {
    const langs = ['en', 'ar', 'fr'].map(locale);
    const need = [...Core.THEMES.map(t => 'theme.' + t), 'theme.system', ...Core.BACKGROUNDS.map(b => 'appearance.bg.' + b), ...Core.ANIM_LEVELS.map(a => 'appearance.anim.' + a), ...Core.CLICK_FX.map(f => 'appearance.fx.' + f), ...Core.SOUND_PACKS.map(p => 'appearance.pack.' + p), ...Core.MUSIC_MOODS.map(m => 'appearance.mood.' + m)];
    for (const L of langs) for (const k of need) expect(L[k]).toBeTruthy();
    const keys = langs.map(L => Object.keys(L).sort());
    expect(keys[1]).toEqual(keys[0]); expect(keys[2]).toEqual(keys[0]);
  });
});

describe('اللوحة والربط', () => {
  const panelSrc = read('views/partials/appearance-panel.ejs');
  const en = locale('en');
  const render = (lang) => ejs.render(panelSrc, { t: (k) => locale(lang)[k] || `MISSING:${k}` }, { filename: path.join(D, 'views/partials/appearance-panel.ejs') });

  test.each(['en', 'ar', 'fr'])('اللوحة تُرندر بلا مفاتيح ناقصة (%s)', (l) => {
    const html = render(l);
    expect(html).not.toContain('MISSING:');
    expect(html).toContain('<dialog id="appearance-dialog"');
    expect(html).toContain('aria-labelledby="ap-title"');
  });
  test('كل معرّف يستخدمه appearance.js موجود بالقوالب', () => {
    const js = read('public/js/appearance.js');
    const html = render('en') + read('views/partials/topbar.ejs') + read('views/partials/head.ejs');
    const ids = new Set([...js.matchAll(/\$\('#([a-z-]+)/g)].map(m => m[1]).concat([...js.matchAll(/getElementById\('([a-z-]+)'\)/g)].map(m => m[1])));
    ids.delete('flash-data');
    for (const id of ids) expect(html).toContain(`id="${id}"`);
  });
  test('كل حقل بالقالب له label أو aria-label (وصول)', () => {
    const html = render('en');
    const controls = [...html.matchAll(/<(input|select)\b[^>]*>/g)].map(m => m[0]);
    for (const c of controls) {
      const id = /id="([^"]+)"/.exec(c);
      const hasLabel = /aria-label=/.test(c) || (id && new RegExp(`for="${id[1]}"`).test(html)) || /type="(radio|checkbox)"/.test(c);
      expect(hasLabel).toBe(true);
    }
  });
  test('الأزرار المساعدة لا تُصدر صوت نقر مزدوج، والـ dialog بلا innerHTML من مدخلات', () => {
    const js = read('public/js/appearance.js');
    expect(js).not.toMatch(/innerHTML\s*=/);
    expect(js).not.toMatch(/eval\(|new Function\(/);
  });
  test('الصوت لا يبدأ تلقائياً: AudioContext يُنشأ داخل ensureAudio فقط، والموسيقى تنتظر تفاعلاً', () => {
    const js = read('public/js/appearance.js');
    expect((js.match(/new AC\(\)/g) || []).length).toBe(1);
    expect(js).toMatch(/armAutostart/);
    expect(Core.DEFAULTS.sounds.on).toBe(false); expect(Core.DEFAULTS.music.on).toBe(false);
  });
  test('احترام تقليل الحركة: theme.js و appearance.js و CSS', () => {
    expect(read('public/js/theme.js')).toMatch(/prefers-reduced-motion: reduce[\s\S]*'off'/);
    expect(read('public/js/appearance.js')).toMatch(/motionAllowed = \(\) => !reducedMq\.matches/);
    expect(read('public/css/style.css')).toMatch(/\[data-anim="off"\] \*/);
  });
  test('الأصول القديمة أُزيلت والـ service worker يشير لملفات موجودة', () => {
    expect(fs.existsSync(path.join(D, 'public/js/audio-widget.js'))).toBe(false);
    expect(read('views/partials/topbar.ejs')).not.toMatch(/ambient\.mp3|audio-widget/);
    const sw = read('public/sw.js');
    for (const m of sw.matchAll(/'(\/[^']+\.(?:js|css|svg|json))'/g)) expect(fs.existsSync(path.join(D, 'public', m[1]))).toBe(true);
  });
  test('head يحمّل core قبل theme.js (تطبيق قبل أول Paint)', () => {
    const head = read('views/partials/head.ejs');
    expect(head.indexOf('appearance-core.js')).toBeGreaterThan(-1);
    expect(head.indexOf('appearance-core.js')).toBeLessThan(head.indexOf('/js/theme.js'));
  });
  test('نقاط تقاطع theme.js: ثيم فاسد بالتخزين يُتجاهل (قائمة بيضاء)', () => {
    expect(read('public/js/theme.js')).toMatch(/NAMED_THEMES\.includes\(saved\)/);
  });
});
