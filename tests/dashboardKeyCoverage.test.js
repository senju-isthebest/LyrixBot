'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', 'dashboard');
const loc = c => JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', `${c}.json`), 'utf8'));
const dicts = { en: loc('en'), ar: loc('ar'), fr: loc('fr') };

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return ['locales', 'node_modules'].includes(e.name) ? [] : walk(p);
    return /\.(js|ejs)$/.test(e.name) ? [p] : [];
  });
}
const used = new Map(); // key -> file
for (const f of walk(ROOT)) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/(?<![\w$.])(?:res\.locals\.)?t\(\s*'([a-zA-Z][\w]*(?:\.[\w]+)+)'/g)) used.set(m[1], path.relative(ROOT, f));
}
test('كل مفتاح لوحة مستعمل موجود بالثلاث لغات', () => {
  const missing = [];
  for (const [k, f] of used) for (const c of Object.keys(dicts)) if (dicts[c][k] === undefined) missing.push(`${c}:${k} (${f})`);
  expect(missing).toEqual([]);
});
test('تطابق {placeholders} بين اللغات للوحة', () => {
  const ph = s => (String(s).match(/\{\w+\}/g) || []).sort().join(',');
  const bad = [];
  for (const k of Object.keys(dicts.en)) for (const c of ['ar', 'fr']) if (dicts[c][k] !== undefined && ph(dicts[c][k]) !== ph(dicts.en[k])) bad.push(`${c}:${k}`);
  expect(bad).toEqual([]);
});
test('ملفات اللوحة الثلاثة بنفس المفاتيح', () => {
  expect(Object.keys(dicts.ar).sort()).toEqual(Object.keys(dicts.en).sort());
  expect(Object.keys(dicts.fr).sort()).toEqual(Object.keys(dicts.en).sort());
});
