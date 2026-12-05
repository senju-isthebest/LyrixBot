'use strict';
const fs = require('fs');
const path = require('path');
const { describeFetchError } = require('../utils/safeFetchErrors');
const t = (key, vars) => `${key}${vars && vars.status ? `:${vars.status}` : ''}`;

const src = fs.readFileSync(path.join(__dirname, '../utils/safeFetch.js'), 'utf8');
const thrown = [...src.matchAll(/new Error\((['`])([^'`]*[\u0600-\u06FF][^'`]*)\1/g)].map(m => m[2].replace(/\$\{[^}]*\}/g, '123'));

test('كل رسائل safeFetch العربية لها مفتاح ترجمة', () => {
  expect(thrown.length).toBeGreaterThan(8);
  const untranslated = thrown.filter(m => !describeFetchError(new Error(m), t).startsWith('fetchError.'));
  expect(untranslated).toEqual([]);
});
test('رمز HTTP يُمرَّر، والأخطاء غير المعروفة تعود كما هي', () => {
  expect(describeFetchError(new Error('فشل تحميل الصورة (HTTP 404).'), t)).toBe('fetchError.httpStatus:404');
  expect(describeFetchError(new Error('Discord API 403'), t)).toBe('Discord API 403');
  expect(describeFetchError(null, t)).toBe('');
});
test('مفاتيح fetchError موجودة في en/ar/fr', () => {
  for (const c of ['en', 'ar', 'fr']) {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, `../dashboard/locales/${c}.json`), 'utf8'));
    for (const k of ['blockedHost', 'dnsFailed', 'invalidUrl', 'onlyHttp', 'credentials', 'timeout', 'tooLarge', 'redirectNoLocation', 'tooManyRedirects', 'notImage', 'httpStatus', 'connectionFailed']) {
      expect(d[`fetchError.${k}`]).toBeTruthy();
    }
  }
});
