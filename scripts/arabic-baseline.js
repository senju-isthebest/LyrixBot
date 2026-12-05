'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const AR = /[\u0600-\u06FF]/;
const SKIP_DIRS = new Set(['commandLocales', 'botLocales']);
const DATA_FILES = new Set(['utils/islamic/surahs.js', 'utils/islamic/reciters.js', 'utils/islamic/RadioChannels.js']);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return SKIP_DIRS.has(e.name) ? [] : walk(p);
    return e.name.endsWith('.js') ? [p] : [];
  });
}
function countFile(file) {
  let n = 0, inBlock = false;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const s = line.trim();
    if (inBlock) { if (s.includes('*/')) inBlock = false; continue; }
    if (s.startsWith('/*')) { if (!s.includes('*/')) inBlock = true; continue; }
    if (s.startsWith('//') || s.startsWith('*')) continue;
    const visible = line.replace(/\s\/\/.*$/, '').replace(/(^|\s)--\s.*$/, ''); // تعليق JS/SQL ملحق
    if (!AR.test(visible)) continue;
    if (s.startsWith('--') || /\bconsole\.(log|error|warn|info)\(/.test(line)) continue;
    if (/\.set(Description|Name)\(/.test(line)) continue; // تعريف السلاش: يُعرَّب عبر utils/commandLocales
    n++;
  }
  return n;
}
function computeBaseline() {
  const out = {};
  for (const d of ['commands', 'events', 'utils', 'dashboard/routes', 'dashboard/services']) for (const f of walk(path.join(ROOT, d))) {
    if (DATA_FILES.has(path.relative(ROOT, f).split(path.sep).join('/'))) continue;
    const c = countFile(f); if (c > 0) out[path.relative(ROOT, f).split(path.sep).join('/')] = c;
  }
  return Object.fromEntries(Object.entries(out).sort());
}
if (require.main === module && process.argv.includes('--write')) {
  const b = computeBaseline();
  fs.writeFileSync(path.join(ROOT, 'tests/fixtures/arabicBaseline.json'), JSON.stringify(b, null, 2) + '\n');
  console.log(`files: ${Object.keys(b).length}, lines: ${Object.values(b).reduce((a, c) => a + c, 0)}`);
}
module.exports = { computeBaseline, countFile };
