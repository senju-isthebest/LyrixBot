const path = require('path');

describe('errors/500.ejs يعرض رمز الخطأ (يحتاج حزمة ejs الحقيقية)', () => {
  const ejs = require('ejs');
  const file = path.join(__dirname, '..', 'dashboard', 'views', 'errors', '500.ejs');
  const t = (k) => ({ 'errors.500.errorId': 'Error ID', 'errors.500.text': 'Unexpected error' }[k] || k);
  const render = (data) => ejs.renderFile(file, { t, title: '500', lang: 'en', dir: 'ltr', ...data }, { async: false });

  test('مع errorId: يظهر بالصفحة مهرَّباً', async () => {
    const html = await render({ errorId: 'a1b2c3d4' });
    expect(html).toContain('Error ID');
    expect(html).toContain('a1b2c3d4');
  });
  test('بدون errorId: لا يظهر سطر الرمز (توافق مع الاستدعاءات القديمة)', async () => {
    const html = await render({});
    expect(html).not.toContain('Error ID');
  });
  test('errorId خبيث لا يصير HTML', async () => {
    const html = await render({ errorId: '<script>alert(1)</script>' });
    expect(html).not.toContain('<script>alert(1)</script>');
  });
});
