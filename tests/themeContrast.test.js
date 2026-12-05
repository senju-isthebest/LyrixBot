const fs = require('fs');
const path = require('path');
const Core = require('../dashboard/public/js/appearance-core.js');
const css = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'public', 'css', 'style.css'), 'utf8');

function block(sel) {
  const out = {};
  const rx = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(?:,[^{]*)?\\{([^}]*)\\}', 'g');
  let m;
  while ((m = rx.exec(css))) for (const d of m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim();
  return out;
}
const hexRgb = (h) => { h = h.replace('#', ''); if (h.length === 3) h = [...h].map((c) => c + c).join(''); return [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16)); };
const cr = (a, b) => Core.contrast(Core.luminance(hexRgb(a)), Core.luminance(hexRgb(b)));

describe('button gradient contrast per theme', () => {
  const rootTokens = block(':root');
  for (const th of Core.THEMES) {
    test(th, () => {
      const t = { ...(th === 'cyberpunk' ? rootTokens : {}), ...block(`[data-theme="${th}"]`) };
      const text = t['--on-accent-text'] || rootTokens['--on-accent-text'];
      const end = t['--btn-end'] || t['--accent-2'];
      expect(cr(t['--accent-1'], text)).toBeGreaterThanOrEqual(4.5);
      expect(cr(end, text)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
