'use strict';
const RULES = [
  [/رابط مرفوض|يشير إلى عنوان شبكة/, 'fetchError.blockedHost'],
  [/تعذّر تحليل النطاق/, 'fetchError.dnsFailed'],
  [/رابط غير صالح/, 'fetchError.invalidUrl'],
  [/http:\/\/ أو https:\/\//, 'fetchError.onlyHttp'],
  [/بيانات اعتماد/, 'fetchError.credentials'],
  [/انتهت (مهلة|المهلة)/, 'fetchError.timeout'],
  [/أكبر من الحد المسموح/, 'fetchError.tooLarge'],
  [/استجابة تحويل/, 'fetchError.redirectNoLocation'],
  [/عدد كبير جداً من التحويلات/, 'fetchError.tooManyRedirects'],
  [/ليس صورة مدعومة/, 'fetchError.notImage'],
  [/فشل تحميل الصورة \(HTTP (\d+)\)/, 'fetchError.httpStatus'],
  [/فشل الاتصال بالرابط/, 'fetchError.connectionFailed'],
];
/** t: res.locals.t (لوحة التحكم). */
function describeFetchError(err, t) {
  const msg = String(err?.message ?? err ?? '');
  for (const [re, key] of RULES) {
    const m = re.exec(msg);
    if (m) return t(key, { status: m[1] });
  }
  return msg;
}
module.exports = { describeFetchError };
