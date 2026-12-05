const fs = require('fs');
const path = require('path');

describe('تدقيق الترجمة: بلا نصوص إنجليزية ثابتة بالملفات المُصلَحة', () => {
  test('confirm-modal.js: بلا نص عربي أو إنجليزي ثابت لأزرار الإلغاء/التأكيد الافتراضية', () => {
    const src = fs.readFileSync(path.join(__dirname, '../dashboard/public/js/confirm-modal.js'), 'utf8');
    expect(src).not.toMatch(/['"]إلغاء['"]/);
    expect(src).not.toMatch(/['"]تأكيد['"](?!\s*الإجراء)/); // نسمح فقط بالتعليقات لو وُجدت، مو نص فعلي بمنطق العرض
    // لازم يقرأ من data-default-*-label بدل نص ثابت بالكود
    expect(src).toMatch(/data-default-cancel-label/);
    expect(src).toMatch(/data-default-confirm-label/);
  });

  test('confirm-modal.ejs: يمرّر النصوص الافتراضية مترجَمة عبر t() مو نص خام', () => {
    const src = fs.readFileSync(path.join(__dirname, '../dashboard/views/partials/confirm-modal.ejs'), 'utf8');
    expect(src).toMatch(/data-default-cancel-label="<%= t\('common\.cancel'\) %>"/);
    expect(src).toMatch(/data-default-confirm-label="<%= t\('common\.confirm'\) %>"/);
  });

  test.each([
    'dashboard/views/admin/multi-guild-overview.ejs',
    'dashboard/views/member/servers.ejs',
    'dashboard/views/public/home.ejs',
  ])('%s: بلا أي title="..." أو نص إنجليزي ظاهر ثابت خارج t()', (relPath) => {
    const src = fs.readFileSync(path.join(__dirname, '..', relPath), 'utf8');
    const hardcodedTitles = src.match(/title="[A-Z][^"%]*"/g) || [];
    expect(hardcodedTitles).toEqual([]);
  });

  test('home.ejs: مترجَم فعلياً الآن (له استدعاءات t() كثيرة) — كان صفر قبل التدقيق', () => {
    const src = fs.readFileSync(path.join(__dirname, '../dashboard/views/public/home.ejs'), 'utf8');
    const tCalls = (src.match(/t\('landing\./g) || []).length;
    expect(tCalls).toBeGreaterThan(20);
  });
});
