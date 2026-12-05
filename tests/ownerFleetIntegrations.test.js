const { computeIntegrationsFailing } = require('../dashboard/routes/owner');

describe('dashboard/routes/owner.js — computeIntegrationsFailing (بند 20: صحة التكاملات بنظرة الأسطول)', () => {
  test('يرجع صفر لسيرفر بدون أي صف بملخّص صحة التكاملات إطلاقاً', () => {
    expect(computeIntegrationsFailing(undefined)).toBe(0);
  });

  test('يجمع أعداد الفشل الثلاثة (RSS/بث/ويبهوك) بشكل صحيح', () => {
    expect(computeIntegrationsFailing({ rssFailing: 2, streamsFailing: 1, webhooksFailing: 3 })).toBe(6);
  });

  test('يرجع صفر لسيرفر عنده تكاملات لكن كلها سليمة (لا فشل)', () => {
    expect(computeIntegrationsFailing({ rssFailing: 0, streamsFailing: 0, webhooksFailing: 0 })).toBe(0);
  });
});
