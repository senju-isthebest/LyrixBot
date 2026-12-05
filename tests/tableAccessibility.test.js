const fs = require('fs');
const path = require('path');

function walk(dir) {
  let out = [];
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) out = out.concat(walk(p));
    else if (f.endsWith('.ejs')) out.push(p);
  }
  return out;
}

const EJS_FILES = walk(path.join(__dirname, '../dashboard/views'));

describe('كل رؤوس الجداول (th) بكل الواجهات: scope + اسم مقروء لقارئ الشاشة', () => {
  test('ما فيه أي <th> بدون سمة scope بأي ملف EJS', () => {
    const offenders = [];
    for (const file of EJS_FILES) {
      const content = fs.readFileSync(file, 'utf8');
      const matches = content.match(/<th>/g);
      if (matches) offenders.push(`${file} (${matches.length})`);
    }
    expect(offenders).toEqual([]);
  });

  test('ما فيه أي <th scope="col"> فاضي بدون أي محتوى أو تسمية مخفية لقارئ الشاشة', () => {
    const offenders = [];
    for (const file of EJS_FILES) {
      const content = fs.readFileSync(file, 'utf8');
      const matches = content.match(/<th scope="col"><\/th>/g);
      if (matches) offenders.push(`${file} (${matches.length})`);
    }
    expect(offenders).toEqual([]);
  });
});
