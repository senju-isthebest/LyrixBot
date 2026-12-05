const fs = require('fs');
const path = require('path');

const css = fs.readFileSync(path.join(__dirname, '../dashboard/public/css/style.css'), 'utf8');
const sidebar = fs.readFileSync(path.join(__dirname, '../dashboard/views/partials/sidebar.ejs'), 'utf8');

describe('رموز التصميم', () => {
  const themeBlocks = {};
  for (const m of css.matchAll(/(?:^|\n)((?::root,\s*)?\[data-theme="[a-z-]+"\])\s*\{([^{}]*)\}/g)) { const key = m[1].replace(/\s+/g, ' '); themeBlocks[key] = new Set([...(themeBlocks[key] || []), ...[...m[2].matchAll(/(--[a-z0-9-]+)\s*:/g)].map(x => x[1])]); }
  const REQUIRED = ['--bg-0', '--bg-1', '--glass-bg', '--glass-border', '--accent-1', '--accent-2', '--success', '--warning', '--danger', '--text-1', '--text-2', '--hairline'];

  test('الثيمات الأربعة معرَّفة وكل واحد يعرّف الرموز الأساسية', () => {
    const names = Object.keys(themeBlocks).join('|');
    for (const t of ['cyberpunk', 'void', 'slate', 'light']) expect(names).toContain(`data-theme="${t}"`);
    for (const [k, set] of Object.entries(themeBlocks).filter(([, st]) => st.size >= 5)) for (const tok of REQUIRED) expect([k, tok, set.has(tok)]).toEqual([k, tok, true]);
  });
  test('كل var(--x) مستخدم له تعريف في مكان ما', () => {
    const declared = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(m => m[1]));
    const used = [...new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map(m => m[1]))];
    expect(used.filter(u => !declared.has(u))).toEqual([]);
  });
  test('رموز المسافات/الاستدارة موجودة والمكوّنات المشتركة معرَّفة', () => {
    for (const tok of ['--space-1', '--space-6', '--radius-sm', '--radius-lg']) expect(css).toContain(tok + ':');
    for (const cls of ['.empty-state', '.notice', '.filter-bar', '.skeleton']) expect(css).toContain(cls + ' ');
  });
  test('إمكانية الوصول: تركيز مرئي وحركة مخفّضة، والـ RTL بخصائص منطقية بالمكوّنات الجديدة', () => {
    expect(css).toMatch(/:focus-visible\s*\{/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    const added = css.slice(css.indexOf('Design system additions'));
    expect(added).toMatch(/border-inline-start-width/);
    expect(added).not.toMatch(/margin-left|margin-right|padding-left|padding-right|text-align:\s*(left|right)/);
  });
});

describe('البنية المعلوماتية (الشريط الجانبي)', () => {
  const linked = [...sidebar.matchAll(/href: '(\/admin[^']*)'/g)].map(m => m[1]);
  const adminDir = path.join(__dirname, '../dashboard/routes/admin');
  const routeGets = new Set();
  for (const f of fs.readdirSync(adminDir).filter(f => f.endsWith('.js'))) {
    for (const m of fs.readFileSync(path.join(adminDir, f), 'utf8').matchAll(/router\.get\('(\/admin[^']*)'/g)) routeGets.add(m[1]);
  }
  const EXEMPT = new Set(['/admin/stat-channels/preview', '/admin/automod-custom']);

  test('كل رابط /admin بالشريط له مسار GET فعلي (لا روابط ميتة)', () => {
    expect(linked.filter(h => !routeGets.has(h))).toEqual([]);
  });
  test('لا صفحة إدارة يتيمة: كل مسار GET صفحة (بلا :param أو .csv/.json) مرتبط بالشريط', () => {
    const orphans = [...routeGets].filter(r => !r.includes(':') && !/\.(csv|json)$/.test(r) && !EXEMPT.has(r) && !linked.includes(r));
    expect(orphans).toEqual([]);
  });
  test('لا رابط مكرر بالشريط، وكل مفاتيح nav.* المستخدمة موجودة بـ EN/AR/FR', () => {
    expect(new Set(linked).size).toBe(linked.length);
    const keys = [...new Set([...sidebar.matchAll(/t\('((?:nav|admin\.inbox)\.[\w.]+)'\)/g)].map(m => m[1]))];
    for (const lang of ['en', 'ar', 'fr']) {
      const dict = JSON.parse(fs.readFileSync(path.join(__dirname, `../dashboard/locales/${lang}.json`), 'utf8'));
      expect(keys.filter(k => !(k in dict))).toEqual([]);
    }
  });
});

describe('style-guide.ejs', () => {
  test.each(['en', 'ar', 'fr'])('يُرندر %s بلا مفتاح ناقص', (lang) => {
    const ejs = require('ejs');
    const dict = JSON.parse(fs.readFileSync(path.join(__dirname, `../dashboard/locales/${lang}.json`), 'utf8'));
    const src = fs.readFileSync(path.join(__dirname, '../dashboard/views/admin/style-guide.ejs'), 'utf8').replace(/<%- include\([^)]*\) %>/g, '');
    const html = ejs.render(src, { t: k => (k in dict ? dict[k] : `MISSING:${k}`), colorTokens: ['--accent-1'], spaceTokens: ['--space-1'] });
    expect(html).not.toContain('MISSING:');
    expect(html).toContain('class="notice error"');
    expect(html).toContain('class="empty-state"');
  });
});
