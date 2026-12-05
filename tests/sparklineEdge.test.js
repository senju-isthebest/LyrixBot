const { buildSparklineSVG: sparkline } = require('../dashboard/services/sparkline');
test('نقطة النهاية الأخيرة داخل حدود الـ SVG كاملة (ما تتقصّ)', () => {
  const svg = sparkline([1, 5, 3, 9], { width: 120, height: 40 });
  const m = svg.match(/<circle cx="([\d.]+)" cy="[\d.]+" r="([\d.]+)"/);
  expect(m).not.toBeNull();
  expect(parseFloat(m[1]) + parseFloat(m[2])).toBeLessThanOrEqual(120);
});
