const fs = require('fs');
const path = require('path');
const Core = require('../dashboard/public/js/appearance-core.js');

const PUB = path.join(__dirname, '..', 'dashboard', 'public');
const read = (p) => fs.readFileSync(path.join(PUB, p), 'utf8');
const sprite = read('emoji/lyrix.svg');
const symbols = [...sprite.matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]);

describe('emoji sprite', () => {
  test('well-formed XML (no duplicate attributes, balanced tags)', () => {
    const tags = sprite.match(/<[^!?\/][^>]*>/g) || [];
    for (const t of tags) {
      const attrs = [...t.matchAll(/\s([a-zA-Z:-]+)=/g)].map((m) => m[1]);
      expect(new Set(attrs).size).toBe(attrs.length);
    }
    expect((sprite.match(/<symbol /g) || []).length).toBe((sprite.match(/<\/symbol>/g) || []).length);
    expect(sprite.trim().endsWith('</svg>')).toBe(true);
  });
  test('symbol ids are unique', () => { expect(new Set(symbols).size).toBe(symbols.length); });
  test('every mapped emoji points at an existing symbol', () => {
    for (const [ch, name] of Object.entries(Core.EMOJI_MAP)) expect(symbols).toContain(name);
  });
  test('map keys carry no variation selector and are single characters/sequences', () => {
    for (const k of Object.keys(Core.EMOJI_MAP)) { expect(k).not.toMatch(/️/); expect(k.length).toBeGreaterThan(0); }
  });
  test('sprite is inert: no scripts, handlers, external refs or foreignObject', () => {
    expect(sprite).not.toMatch(/<script|<foreignObject|\son[a-z]+\s*=|javascript:|<image|xlink:href|href="(?!#)/i);
    expect(sprite).not.toMatch(/url\(\s*['"]?(?!#)/i);
  });
  test('colours come from theme variables (themeable)', () => {
    expect(sprite).toMatch(/var\(--accent-1/);
    expect(sprite).toMatch(/var\(--success/);
    expect(sprite).toMatch(/var\(--danger/);
  });
  test('size is sane', () => { expect(Buffer.byteLength(sprite)).toBeLessThan(80 * 1024); });
});

describe('emoji used by the dashboard views are covered', () => {
  test('the most common emoji in views are mapped', () => {
    const must = ['⚠', '➕', '✅', '\u{1F5D1}', '\u{1F512}', '❌', '\u{1F4CB}', '\u{1F3AB}', '\u{1F3A8}', '\u{1F6E1}', '⚙', '\u{1F3C6}'];
    for (const m of must) expect(Core.EMOJI_MAP[m]).toBeTruthy();
  });
});

describe('sanitize: font / fontScale / emojiSet', () => {
  test('defaults leave the current look unchanged', () => {
    const d = Core.sanitize(null);
    expect(d.font).toBe('system'); expect(d.fontScale).toBe(100); expect(d.emojiSet).toBe('lyrix');
  });
  test('whitelists', () => {
    expect(Core.sanitize({ font: 'inter' }).font).toBe('inter');
    expect(Core.sanitize({ font: 'Comic Sans; } body{display:none' }).font).toBe('system');
    expect(Core.sanitize({ font: '__proto__' }).font).toBe('system');
    expect(Core.sanitize({ emojiSet: 'native' }).emojiSet).toBe('native');
    expect(Core.sanitize({ emojiSet: '<img>' }).emojiSet).toBe('lyrix');
  });
  test('fontScale snaps only to allowed values', () => {
    for (const ok of Core.FONT_SCALES) expect(Core.sanitize({ fontScale: ok }).fontScale).toBe(ok);
    expect(Core.sanitize({ fontScale: 300 }).fontScale).toBe(100);
    expect(Core.sanitize({ fontScale: 107 }).fontScale).toBe(100);
    expect(Core.sanitize({ fontScale: 'abc' }).fontScale).toBe(100);
    expect(Core.sanitize('{"fontScale":"110"}').fontScale).toBe(110);
  });
});

describe('fonts: files, licences, CSS', () => {
  const css = read('css/fonts.css');
  const files = [...css.matchAll(/url\('\/fonts\/([^']+)'\)/g)].map((m) => m[1]);
  test('every @font-face file exists and is a real woff2', () => {
    expect(files.length).toBeGreaterThanOrEqual(10);
    for (const f of files) {
      const buf = fs.readFileSync(path.join(PUB, 'fonts', f));
      expect(buf.slice(0, 4).toString('latin1')).toBe('wOF2');
      expect(buf.length).toBeLessThan(200 * 1024);
    }
  });
  test('all fonts are swap + same-origin only', () => {
    expect(css).not.toMatch(/https?:\/\//);
    const faces = css.match(/@font-face[^}]+}/g);
    for (const f of faces) expect(f).toMatch(/font-display:\s*swap/);
  });
  test('OFL licence text is shipped for every family', () => {
    const lic = read('fonts/LICENSES.txt');
    expect(lic).toMatch(/SIL OPEN FONT LICENSE/i);
    for (const fam of ['inter', 'outfit', 'space-grotesk', 'nunito', 'lexend', 'jetbrains-mono', 'cairo', 'noto-kufi-arabic', 'atkinson-hyperlegible']) expect(lic).toContain(fam);
  });
  test('every selectable font has a CSS rule; system has none (default untouched)', () => {
    const style = read('css/style.css');
    for (const f of Core.FONTS.filter((x) => x !== 'system')) expect(style).toContain(`:root[data-font="${f}"]`);
    expect(style).not.toContain(':root[data-font="system"] {');
    for (const s of Core.FONT_SCALES.filter((x) => x !== 100)) expect(style).toContain(`:root[data-fscale="${s}"]`);
  });
  test('body font reads --font-ui with the original stack as fallback', () => {
    const style = read('css/style.css');
    expect(style).toMatch(/font-family:\s*var\(--font-ui,\s*'Segoe UI'/);
    expect(style).toMatch(/\[dir="rtl"\] body \{ font-family: var\(--font-ui,\s*'Tahoma'/);
  });
});

describe('wiring', () => {
  test('theme.js applies font/scale/emoji attributes before paint', () => {
    const t = read('js/theme.js');
    expect(t).toContain("'data-font'"); expect(t).toContain("'data-fscale'"); expect(t).toContain("'data-emoji'");
  });
  test('head loads fonts.css, foot loads emoji.js, SW caches them', () => {
    const v = (f) => fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'views', 'partials', f), 'utf8');
    expect(v('head.ejs')).toContain('/css/fonts.css');
    expect(v('foot.ejs')).toContain('/js/emoji.js');
    const sw = read('sw.js');
    for (const f of ['/css/fonts.css', '/js/emoji.js', '/emoji/lyrix.svg']) expect(sw).toContain(f);
  });
  test('emoji.js builds DOM safely (no innerHTML/insertAdjacentHTML/eval) and skips risky containers', () => {
    const j = read('js/emoji.js');
    expect(j).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
    for (const sel of ['textarea', 'input', 'select', 'option', 'code', 'pre', 'script', 'style', '[data-no-emoji]', '.lx-emoji']) expect(j).toContain(sel);
    expect(j).toContain("createElementNS");
  });
  test('panel offers every font, scale and emoji set; locale keys exist in EN/AR/FR', () => {
    const panel = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'views', 'partials', 'appearance-panel.ejs'), 'utf8');
    for (const f of Core.FONTS) expect(panel).toContain(`'${f}'`);
    const keys = ['font', 'fontFamily', 'fontSize', 'fontHint', 'emoji', 'emoji.lyrix', 'emoji.native', 'emojiHint', ...Core.FONTS.map((f) => 'font.' + f)];
    for (const l of ['en', 'ar', 'fr']) {
      const j = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'locales', l + '.json'), 'utf8'));
      for (const k of keys) expect(typeof j['appearance.' + k]).toBe('string');
    }
  });
});
