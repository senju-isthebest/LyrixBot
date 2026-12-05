'use strict';
const fs = require('fs');
const path = require('path');
const { computeBaseline } = require('../scripts/arabic-baseline');
const saved = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/arabicBaseline.json'), 'utf8'));

test('لا نص عربي حرفي جديد في commands/ events/ utils/ (استخدم botT)', () => {
  const now = computeBaseline();
  const regressions = Object.entries(now).filter(([f, n]) => n > (saved[f] || 0)).map(([f, n]) => `${f}: ${saved[f] || 0} → ${n}`);
  expect(regressions).toEqual([]);
});
test('الملفات المرحّلة (case.js) تبقى صفراً', () => {
  expect(computeBaseline()['commands/case.js']).toBeUndefined();
});
test('السقف المحفوظ غير قديم: لا ملف مسجَّل صار أقل دون تحديث الملف (يمنع تراكم هامش كاذب)', () => {
  const now = computeBaseline();
  const stale = Object.entries(saved).filter(([f, n]) => (now[f] || 0) < n).map(([f, n]) => `${f}: saved ${n}, now ${now[f] || 0}`);
  expect(stale).toEqual([]);
});
