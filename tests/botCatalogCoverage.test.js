'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const load = c => JSON.parse(fs.readFileSync(path.join(ROOT, 'utils/botLocales', `${c}.json`), 'utf8'));
const cats = { ar: load('ar'), en: load('en'), fr: load('fr') };

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? (['node_modules', 'botLocales', 'commandLocales'].includes(e.name) ? [] : walk(p)) : (e.name.endsWith('.js') ? [p] : []);
  });
}
const used = new Set();
const dynamicPrefixes = [];
for (const d of ['commands', 'events', 'utils', 'dashboard']) {
  for (const f of walk(path.join(ROOT, d))) {
    const src = fs.readFileSync(f, 'utf8');
    if (!/botI18n/.test(src)) continue;
    for (const m of src.matchAll(/\bbotT\((?:[^,()]|\{[^}]*\})+,\s*'([\w.]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/`([A-Za-z_]+\.(?:\w+\.)*\w*)\$\{/g)) dynamicPrefixes.push(m[1]);
    if (/const t = \([^)]*\) => botT\(/.test(src)) for (const m of src.matchAll(/\bt\(\s*'([\w.]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/'([A-Za-z_]+(?:\.\w+)+)'/g)) if (cats.ar[m[1]] !== undefined) used.add(m[1]);
    for (const m of src.matchAll(/\?\s*'((?:[a-z]+)\.\w+)'\s*:\s*'((?:[a-z]+)\.\w+)'/g)) { used.add(m[1]); used.add(m[2]); }
  }
}
const ph = s => (s.match(/\{\w+\}/g) || []).sort().join(',');

test('كل مفتاح مستعمل موجود في ar/en/fr', () => {
  const missing = [];
  for (const k of used) for (const c of Object.keys(cats)) if (!cats[c][k]) missing.push(`${c}:${k}`);
  expect(missing).toEqual([]);
});
test('تطابق {placeholders} بين اللغات', () => {
  const bad = [];
  for (const k of Object.keys(cats.ar)) for (const c of ['en', 'fr']) if (cats[c][k] && ph(cats[c][k]) !== ph(cats.ar[k])) bad.push(`${c}:${k}`);
  expect(bad).toEqual([]);
});
test('لا مفتاح يتيم: كل مفتاح في ar مستعمل في الكود', () => {
  expect(Object.keys(cats.ar).filter(k => !used.has(k) && !dynamicPrefixes.some(p => k.startsWith(p)))).toEqual([]);
});
test('ar وen وfr متطابقة المفاتيح', () => {
  expect(Object.keys(cats.en).sort()).toEqual(Object.keys(cats.ar).sort());
  expect(Object.keys(cats.fr).sort()).toEqual(Object.keys(cats.ar).sort());
});
