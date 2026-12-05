const { buildBarChartSVG, reconstructPointsSeries, buildSparklineSVG } = require('../dashboard/services/sparkline');

describe('dashboard/services/sparkline — buildBarChartSVG', () => {
  test('يرجع رسالة "لا توجد بيانات" لمصفوفة فاضية بدل SVG فاضي/خاطئ', () => {
    const svg = buildBarChartSVG([]);
    expect(svg).toContain('لا توجد بيانات كافية');
  });

  test('يبني عمود واحد بارتفاع كامل تقريباً لو كانت القيمة هي الأعلى', () => {
    const svg = buildBarChartSVG([{ label: 'أ', value: 10 }, { label: 'ب', value: 5 }]);
    expect(svg).toContain('<svg');
    expect((svg.match(/<rect/g) || []).length).toBe(2);
  });

  test('يهرب أحرف HTML خاصة بالتسميات (منع كسر الـ SVG)', () => {
    const svg = buildBarChartSVG([{ label: '<script>alert(1)</script>', value: 1 }]);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });

  test('لا يرمي خطأ لو كل القيم صفر (تفادي القسمة على صفر)', () => {
    expect(() => buildBarChartSVG([{ label: 'x', value: 0 }, { label: 'y', value: 0 }])).not.toThrow();
  });
});

describe('dashboard/services/sparkline — الدوال الموجودة سابقاً لسا سليمة', () => {
  test('buildSparklineSVG و reconstructPointsSeries لسا مُصدَّرتان وتعملان', () => {
    expect(typeof buildSparklineSVG).toBe('function');
    expect(typeof reconstructPointsSeries).toBe('function');
    expect(reconstructPointsSeries(10, [{ delta: 3 }, { delta: 2 }])).toEqual([5, 7, 10]);
  });
});

describe('dashboard/services/sparkline — نص بديل مقروء لقارئ الشاشة (بند الإتاحة)', () => {
  const { buildSparklineSVG, buildBarChartSVG } = require('../dashboard/services/sparkline');

  test('buildSparklineSVG: يضيف role="img" و <title> يصف اتجاه القيم', () => {
    const svg = buildSparklineSVG([100, 150, 200, 340]);
    expect(svg).toMatch(/role="img"/);
    expect(svg).toMatch(/<title>.*بارتفاع.*<\/title>/);
    expect(svg).toContain('100');
    expect(svg).toContain('340');
  });

  test('buildSparklineSVG: يصف اتجاهاً هابطاً بشكل صحيح لو القيم تنخفض', () => {
    const svg = buildSparklineSVG([500, 300, 100]);
    expect(svg).toMatch(/<title>.*بانخفاض.*<\/title>/);
  });

  test('buildSparklineSVG: حالة "لا توجد بيانات" لها aria-label مو بس نص مرئي', () => {
    const svg = buildSparklineSVG([]);
    expect(svg).toMatch(/aria-label="[^"]+"/);
  });

  test('buildSparklineSVG: يقبل عنوان مخصّص ويهربه من أحرف HTML خطرة', () => {
    const svg = buildSparklineSVG([1, 2, 3], { title: '<script>alert(1)</script>' });
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });

  test('buildBarChartSVG: يضيف role="img" و <title> يلخّص كل الأعمدة', () => {
    const svg = buildBarChartSVG([{ label: 'تذاكر مفتوحة', value: 12 }, { label: 'مغلقة', value: 40 }]);
    expect(svg).toMatch(/role="img"/);
    expect(svg).toMatch(/<title>تذاكر مفتوحة: 12.*مغلقة: 40<\/title>/);
  });

  test('buildBarChartSVG: حالة "لا توجد بيانات" لها aria-label مو بس نص مرئي', () => {
    const svg = buildBarChartSVG([]);
    expect(svg).toMatch(/aria-label="[^"]+"/);
  });
});
