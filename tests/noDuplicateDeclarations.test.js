const fs = require('fs');
const path = require('path');

const UTILS = path.join(__dirname, '..', 'utils');
const files = fs.readdirSync(UTILS).filter(f => f.endsWith('.js')).map(f => path.join(UTILS, f));

test.each(files.map(f => [path.basename(f), f]))('%s: لا دوال مكررة المستوى الأعلى', (name, file) => {
  const src = fs.readFileSync(file, 'utf8');
  const names = [...src.matchAll(/^(?:async )?function\s+(\w+)\s*\(/gm)].map(m => m[1]);
  const dups = [...new Set(names.filter(n => names.indexOf(n) !== names.lastIndexOf(n)))];
  expect(dups).toEqual([]);
});

test('database.js: لا مفاتيح مكررة بـ module.exports', () => {
  const src = fs.readFileSync(path.join(UTILS, 'database.js'), 'utf8');
  const block = /module\.exports = \{([\s\S]*?)\n\};/.exec(src)[1];
  const keys = block.split(/[,\n]/).map(k => k.trim()).filter(k => k && !k.startsWith('//') && /^[A-Za-z_]\w*$/.test(k));
  expect(keys.length).toBeGreaterThan(200);
  const dups = [...new Set(keys.filter(k => keys.indexOf(k) !== keys.lastIndexOf(k)))];
  expect(dups).toEqual([]);
});

test('الفحص يلتقط التكرار فعلاً (حارس ذاتي)', () => {
  const sample = 'function a() {}\nfunction b() {}\nfunction a() {}\n';
  const names = [...sample.matchAll(/^(?:async )?function\s+(\w+)\s*\(/gm)].map(m => m[1]);
  expect([...new Set(names.filter(n => names.indexOf(n) !== names.lastIndexOf(n)))]).toEqual(['a']);
});
