const fs = require('fs');
const path = require('path');

function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? jsFiles(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []);
}

test('لا كتلة catch بمسارات اللوحة تسجّل بـ console.error بدون logError', () => {
  const offenders = [];
  let scanned = 0;
  for (const file of jsFiles(path.join(__dirname, '..', 'dashboard', 'routes'))) {
    const src = fs.readFileSync(file, 'utf8');
    const re = /catch\s*(?:\(\w+\))?\s*\{/g;
    let m;
    while ((m = re.exec(src))) {
      let i = re.lastIndex, depth = 1;
      while (depth > 0 && i < src.length) { const c = src[i++]; if (c === '{') depth++; else if (c === '}') depth--; }
      const body = src.slice(re.lastIndex, i - 1);
      scanned++;
      if (/console\.error\(/.test(body) && !/logError\(/.test(body)) {
        offenders.push(`${path.relative(process.cwd(), file)}:${src.slice(0, m.index).split('\n').length}`);
      }
    }
  }
  expect(scanned).toBeGreaterThan(40); // حماية من فحص فارغ
  expect(offenders).toEqual([]);
});

test('لا سلسلة .catch(...) بمسارات اللوحة تسجّل بـ console.error بدون logError', () => {
  const offenders = [];
  for (const file of jsFiles(path.join(__dirname, '..', 'dashboard', 'routes'))) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((l, i) => { if (/\.catch\([^)]*=>[^\n]*console\.error\(/.test(l) && !/logError\(/.test(l)) offenders.push(`${path.relative(process.cwd(), file)}:${i + 1}`); });
  }
  expect(offenders).toEqual([]);
});
