'use strict';
const fs = require('fs');
const path = require('path');
const DASH = path.join(__dirname, '..', 'dashboard');
const css = fs.readFileSync(path.join(DASH, 'public/css/style.css'), 'utf8');

function ruleBody(selectorRe) {
  const m = selectorRe.exec(css); if (!m) return null;
  const start = css.indexOf('{', m.index); return css.slice(start + 1, css.indexOf('}', start));
}
describe('نموذج التمرير', () => {
  test('html, body لا يقصّان التمرير ولا يثبّتان الارتفاع على 100vh', () => {
    const body = ruleBody(/(^|\n)html, body \{/);
    expect(body).toBeTruthy();
    expect(body).not.toMatch(/overflow\s*:\s*hidden/);
    expect(body).not.toMatch(/(^|[^-])height\s*:\s*100vh/);
    expect(body).toMatch(/min-height\s*:\s*100dvh/);
  });
  test('.app-shell و.main لا يُنشئان حاوية تمرير داخلية', () => {
    const shell = ruleBody(/(^|\n)\.app-shell \{/); const main = ruleBody(/(^|\n)\.main \{/);
    expect(shell).not.toMatch(/overflow\s*:\s*(hidden|auto|scroll)/);
    expect(main).not.toMatch(/overflow(-y)?\s*:\s*(auto|scroll)/);
    expect(main).not.toMatch(/(^|[^-])height\s*:\s*100vh/);
  });
  test('صفحة السيرفرات (picker) لا تعتمد overflow على body', () => {
    const picker = ruleBody(/\.marketing-page, \.picker-page \{/);
    expect(picker).toBeTruthy(); expect(picker).not.toMatch(/overflow-y\s*:\s*auto/);
  });
  test('الشريط العلوي لاصق', () => {
    expect(css).toMatch(/\.topbar \{[^}]*position:\s*sticky/);
  });
});

describe('معرّفات العناصر التي يستعملها JS', () => {
  const views = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.ejs')) views.push(fs.readFileSync(p, 'utf8')); } })(path.join(DASH, 'views'));
  const allViews = views.join('\n');
  const FILES = ['sidebar.js', 'ux.js', 'telemetry.js', 'theme.js', 'appearance.js', 'notifications.js', 'guild-switcher.js'];
  test.each(FILES)('كل getElementById في %s موجود بالقوالب أو يُنشأ ديناميكياً', (f) => {
    const src = fs.readFileSync(path.join(DASH, 'public/js', f), 'utf8');
    const ids = [...new Set([...src.matchAll(/getElementById\(\s*'([\w-]+)'\s*\)/g)].map(m => m[1]))];
    const missing = ids.filter(id => !new RegExp(`id=["']${id}["']`).test(allViews) && !new RegExp(`\\.id\\s*=\\s*['"]${id}['"]|id=["']${id}["']|setAttribute\\(\\s*['"]id['"]\\s*,\\s*['"]${id}['"]`).test(src));
    expect(missing).toEqual([]);
  });
});

test('ux.js محمّل في القالب الرئيسي وصفحة السيرفرات', () => {
  expect(fs.readFileSync(path.join(DASH, 'views/partials/head.ejs'), 'utf8')).toContain('/js/ux.js');
  expect(fs.readFileSync(path.join(DASH, 'views/member/servers.ejs'), 'utf8')).toContain('/js/ux.js');
});
test('قائمة التفضيلات تحوي عناصر التحكم القديمة بمعرّفاتها (لا ميزة محذوفة)', () => {
  const top = fs.readFileSync(path.join(DASH, 'views/partials/topbar.ejs'), 'utf8');
  for (const id of ['lang-select', 'theme-select', 'appearance-open', 'audio-toggle', 'notif-bell', 'notif-panel', 'guild-switcher', 'sidebar-toggle', 'tm-members', 'tm-voice', 'tm-uptime', 'tm-ping', 'ticker-track']) expect(top).toContain(`id="${id}"`);
});
