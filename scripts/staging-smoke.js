#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
const ok = (m) => console.log(`  ✔ ${m}`);
const bad = (m) => { failed++; console.log(`  ✘ ${m}`); };

console.log('\n(أ) فحوص آلية (بلا ديسكورد)');

// الأوامر
const names = new Map();
for (const f of fs.readdirSync(path.join(root, 'commands')).filter((x) => x.endsWith('.js'))) {
  try {
    const cmd = require(path.join(root, 'commands', f));
    const json = cmd.data?.toJSON?.();
    if (!json || typeof cmd.execute !== 'function') { bad(`commands/${f}: يفتقد data/execute`); continue; }
    if (names.has(json.name)) bad(`اسم أمر مكرر: ${json.name} (${names.get(json.name)} و ${f})`);
    names.set(json.name, f);
    if (!json.description || json.description.length > 100) bad(`commands/${f}: وصف غير صالح`);
  } catch (e) { bad(`commands/${f}: فشل التحميل — ${e.message}`); }
}
if (names.size <= 100) ok(`${names.size} أمر محمّل وأسماؤها فريدة`); else bad(`${names.size} أمراً يتجاوز حد ديسكورد 100`);

// الأحداث
let ev = 0;
for (const f of fs.readdirSync(path.join(root, 'events')).filter((x) => x.endsWith('.js'))) {
  try { const e = require(path.join(root, 'events', f)); if (!e.name) continue; /* utility كما يتخطاها index.js */ if (typeof e.execute !== 'function') bad(`events/${f}: يفتقد execute`); else ev++; }
  catch (e) { bad(`events/${f}: فشل التحميل — ${e.message}`); }
}
ok(`${ev} حدثاً محمّلاً`);

// اللغات
const loc = {};
for (const l of ['en', 'ar', 'fr']) loc[l] = new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'dashboard/locales', `${l}.json`), 'utf8'))));
for (const l of ['ar', 'fr']) {
  const miss = [...loc.en].filter((k) => !loc[l].has(k));
  const extra = [...loc[l]].filter((k) => !loc.en.has(k));
  if (miss.length || extra.length) bad(`${l}: ${miss.length} مفتاح ناقص، ${extra.length} زائد`); else ok(`${l}: مطابق لـ en (${loc.en.size} مفتاح)`);
}

console.log(`
(ب) قائمة تحقق يدوية على سيرفر تجريبي حقيقي — لم تُنفَّذ بهذا السكربت
  [ ] node deploy-commands.js على السيرفر التجريبي، وظهور الأوامر
  [ ] /help يظهر بالعربية والإنجليزية والفرنسية
  [ ] تذكرة: فتح ← استلام ← إغلاق ← وصول النسخة والاستبيان
  [ ] تقديم: إرسال ← قبول بحسب رتبة المراجع (وفحص رفض غير المخوَّل)
  [ ] مسابقة: إنشاء ← انتهاء ← فائز واحد (ولا مكافأة مزدوجة عند ضغطتين)
  [ ] أتمتة: قاعدة role_added/voice_join تُنفَّذ مرة، وقاعدة حلقية تُرفض من اللوحة
  [ ] مود: ban/timeout مؤقت ينتهي ويُسجَّل بالقضايا
  [ ] لوحة التحكم: تسجيل دخول، تبديل السيرفر، عدم رؤية بيانات سيرفر آخر
  [ ] نسخة احتياطية: تصدير ← تجربة استرجاع (dry run) ← استرجاع
  [ ] صفحة "صحة المهام" خالية من الأخطاء بعد 10 دقائق من الإقلاع
`);
process.exit(failed ? 1 : 0);
