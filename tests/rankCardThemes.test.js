const fs = require('fs');
const path = require('path');
const { RANK_CARD_THEMES, resolveRankCardTheme, DEFAULT_THEME } = require('../utils/rankCardThemes');
const { validateConfigField } = require('../utils/configValidation');
const { CONFIG_MANIFEST } = require('../utils/configManifest');
const { generateRankCard } = require('../utils/rankCard');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const css = fs.readFileSync(path.join(__dirname, '../dashboard/public/css/style.css'), 'utf8');
function tokens(theme) {
  const pat = theme === 'cyberpunk' ? ':root,\\s*\\[data-theme="cyberpunk"\\]' : `\\[data-theme="${theme}"\\]`;
  const out = {};
  for (const m of css.matchAll(new RegExp(`(?:^|\\n)(?:${pat})\\s*\\{([^{}]*)\\}`, 'g'))) for (const t of m[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[t[1]] = t[2].trim();
  return out;
}

describe('الألوان مطابقة لثيمات اللوحة', () => {
  test.each(Object.keys(RANK_CARD_THEMES))('%s', (name) => {
    const c = tokens(name), t = RANK_CARD_THEMES[name];
    expect([t.bg0, t.bg1, t.accent1, t.accent2, t.text1, t.text2, t.success]).toEqual([c['--bg-0'], c['--bg-1'], c['--accent-1'], c['--accent-2'], c['--text-1'], c['--text-2'], c['--success']]);
  });
  test('ثيم مجهول/خبيث ⇒ الافتراضي', () => {
    for (const bad of ['nope', '__proto__', 'constructor', undefined, null, 5]) expect(resolveRankCardTheme(bad)).toBe(RANK_CARD_THEMES[DEFAULT_THEME]);
  });
});

describe('إعداد RANK_CARD_THEME', () => {
  const field = CONFIG_MANIFEST.flatMap(g => g.fields).find(f => f.key === 'RANK_CARD_THEME');
  test('قائمة بيضاء: صالح يُقبل، فاضي يعيد الضبط، غيره يُرفض', () => {
    expect(validateConfigField(field, 'slate')).toEqual({ ok: true, value: 'slate' });
    expect(validateConfigField(field, '')).toEqual({ ok: true, value: '' });
    expect(validateConfigField(field, 'red').ok).toBe(false);
    expect(validateConfigField(field, '<script>').ok).toBe(false);
  });
  test('الخيارات تطابق ثيمات الحزمة', () => { expect(field.options).toEqual(Object.keys(RANK_CARD_THEMES)); });
});

describe('توليد البطاقة', () => {
  const base = { username: 'Test', avatarUrl: 'http://127.0.0.1:9/a.png', points: 123, rank: 4, tierName: 'T', progress: 0.5 };
  async function corner(theme) {
    const png = await generateRankCard({ ...base, theme });
    const img = await loadImage(png);
    const c = createCanvas(img.width, img.height); const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    return Array.from(x.getImageData(450, 140, 1, 1).data.slice(0, 3)).join(',');
  }
  test('PNG صالح لكل ثيم وبألوان خلفية مختلفة بين الداكن والفاتح', async () => {
    const [cy, li] = [await corner('cyberpunk'), await corner('light')];
    expect(cy).not.toBe(li);
    const lum = (s) => s.split(',').reduce((a, b) => a + Number(b), 0);
    expect(lum(li)).toBeGreaterThan(lum(cy));
  }, 30000);
  test('ثيم غير معروف لا يرمي ويستخدم الافتراضي', async () => {
    expect(await corner('zzz')).toBe(await corner('cyberpunk'));
  }, 30000);
});
