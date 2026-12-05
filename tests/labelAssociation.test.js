const fs = require('fs');
const path = require('path');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.ejs')) out.push(full);
  }
  return out;
}

function stripEjsTags(html) {
  return html.replace(/<%[\s\S]*?%>/g, '');
}

function findLabels(html) {
  const cleaned = stripEjsTags(html);
  const results = [];
  const labelRe = /<label\b([^>]*)>([\s\S]*?)<\/label>/gi;
  let m;
  while ((m = labelRe.exec(cleaned))) {
    const [raw, attrs, inner] = m;
    results.push({
      raw,
      hasFor: /\bfor\s*=/.test(attrs),
      wrapsControl: /<(input|select|textarea)\b/i.test(inner),
    });
  }
  return results;
}

const STILL_PENDING = new Set([]);

describe('كل <label> بكل ملفات EJS: مرتبط فعلياً بحقله (for=/id= أو تغليف مباشر)', () => {
  const files = walk('dashboard/views');

  test('الملفات المُصلَحة هذه الجلسة: صفر تسميات بلا ربط فعلي (يمنع رجوع الباگ)', () => {
    const fixedFiles = files.filter(f => !STILL_PENDING.has(path.basename(f)));
    const violations = [];
    for (const f of fixedFiles) {
      const labels = findLabels(fs.readFileSync(f, 'utf8'));
      for (const l of labels) {
        if (!l.hasFor && !l.wrapsControl) violations.push(`${f}: ${l.raw.slice(0, 80)}`);
      }
    }
    expect(violations).toEqual([]);
  });

  test('STILL_PENDING نفسها لسا فيها ملفات موجودة فعلاً بالمشروع (لا قائمة قديمة عن ملفات حُذفت)', () => {
    const basenames = new Set(files.map(f => path.basename(f)));
    for (const pending of STILL_PENDING) {
      expect(basenames.has(pending)).toBe(true);
    }
  });

  test('توثيق الحالة الحالية: عدد التسميات غير المربوطة بالملفات المتبقية (معلومة، لا فشل)', () => {
    let totalViolations = 0;
    for (const f of files) {
      if (!STILL_PENDING.has(path.basename(f))) continue;
      const labels = findLabels(fs.readFileSync(f, 'utf8'));
      totalViolations += labels.filter(l => !l.hasFor && !l.wrapsControl).length;
    }
    expect(totalViolations).toBe(0);
  });

  test('ما فيه id مكرر ثابت (غير ديناميكي) داخل أي ملف EJS — يمنع ربط تسمية بحقل خاطئ', () => {
    const dups = [];
    for (const f of files) {
      const ids = [...fs.readFileSync(f, 'utf8').matchAll(/\bid="([^"<]+)"/g)].map(m => m[1]);
      const seen = new Set();
      for (const id of ids) { if (seen.has(id)) dups.push(`${f}: ${id}`); seen.add(id); }
    }
    expect(dups).toEqual([]);
  });
});
