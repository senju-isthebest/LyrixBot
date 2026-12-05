const fs = require('fs');
const path = require('path');

const CSS = fs.readFileSync(path.join(__dirname, '../dashboard/public/css/style.css'), 'utf8');
const APPLICATIONS_EJS = fs.readFileSync(path.join(__dirname, '../dashboard/views/admin/applications.ejs'), 'utf8');

describe('dashboard/public/css/style.css — إصلاحات لوحة التحكم على الجوال (بند 3.3)', () => {
  test('جداول البيانات تصبح قابلة للتمرير أفقياً على الشاشات الضيقة بدل تكسير تخطيط الصفحة', () => {
    const mobileBlockMatch = CSS.match(/@media \(max-width: 860px\) \{[\s\S]*?\n\}/);
    expect(mobileBlockMatch).not.toBeNull();
    const mobileBlock = mobileBlockMatch[0];
    expect(mobileBlock).toMatch(/table\.data-table(,\s*table\.table)?\s*\{[^}]*display:\s*block/);
    expect(mobileBlock).toMatch(/table\.data-table(,\s*table\.table)?\s*\{[^}]*overflow-x:\s*auto/);
  });

  test('شريط أزرار الأعلى (topbar-actions) يلتف بدل ما يفيض خارج الشاشة', () => {
    expect(CSS).toMatch(/\.topbar-actions\s*\{[^}]*flex-wrap:\s*wrap/);
  });

  test('نافذة الإشعارات المنسدلة بعرض متجاوب مو عرض ثابت يفيض على شاشة ضيقة', () => {
    expect(CSS).toMatch(/\.notif-panel\s*\{[^}]*width:\s*min\(320px/);
    expect(CSS).not.toMatch(/\.notif-panel\s*\{[^}]*width:\s*320px\s*;/);
  });

  test('بطاقة تسجيل الدخول بعرض متجاوب — كانت 380px ثابتة تفيض على شاشة 320-360px', () => {
    expect(CSS).toMatch(/\.login-card\s*\{[^}]*width:\s*min\(380px,\s*calc\(100vw/);
  });

  test('حزمة التنبيهات (toast-stack) بحد أقصى متجاوب مع عرض الشاشة', () => {
    expect(CSS).toMatch(/\.toast-stack\s*\{[^}]*max-width:\s*min\(380px,\s*calc\(100vw/);
  });

  test('رسوم Sparkline (SVG) تتقلّص لتناسب حاويتها الأضيق بدل عرض ثابت بالبكسل', () => {
    expect(CSS).toMatch(/\bsvg\s*\{[^}]*max-width:\s*100%/);
  });

  test('الوضع المظلم بالثيمات الثلاث القديمة ما تغيّر — نفس عدد الرموز بكل ثيم', () => {
    const themeBlocks = ['cyberpunk', 'void', 'slate', 'light'].map((name) => {
      const re = new RegExp(`\\[data-theme="${name}"\\]\\s*\\{([^}]*)\\}`);
      const m = CSS.match(re);
      expect(m).not.toBeNull();
      return (m[1].match(/--[\w-]+:/g) || []).length;
    });
    // كل الثيمات الأربعة لازم تعرّف نفس عدد الرموز بالضبط
    expect(new Set(themeBlocks).size).toBe(1);
  });
});

describe('dashboard/views/admin/applications.ejs — نافذة قرار الطلب متجاوبة (بند 3.3)', () => {
  test('نافذة "السبب" بعرض متجاوب بدل 400px ثابتة تفيض على الجوال', () => {
    const modalLine = APPLICATIONS_EJS.split('\n').find((l) => l.includes('id="decide-modal"'));
    expect(modalLine).toBeDefined();
    expect(modalLine).toMatch(/width:\s*min\(400px,\s*calc\(100vw/);
    expect(modalLine).not.toMatch(/width:\s*400px\s*;/);
  });
});

describe('dashboard/public/css/style.css — حالة تركيز مرئية لكل عنصر تفاعلي (بند الإتاحة)', () => {
  const fs = require('fs');
  const path = require('path');
  const CSS = fs.readFileSync(path.join(__dirname, '../dashboard/public/css/style.css'), 'utf8');

  test(':focus-visible معرّف عالمياً بمؤشر واضح (outline)، مو معتمد على :focus فقط', () => {
    expect(CSS).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent-1\)/);
  });

  test('حقل بحث لوحة الأوامر (cmdk-input) له مؤشر تركيز بعد ما كان outline:none بلا أي بديل', () => {
    expect(CSS).toMatch(/\.cmdk-input:focus-visible\s*\{[^}]*box-shadow/);
  });

  test('تفضيل تقليل الحركة يعطّل حركة دخول الصفحة وتأثيرات hover مو بس الخلفية المتحركة', () => {
    const reducedMotionBlock = CSS.match(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/);
    expect(reducedMotionBlock).not.toBeNull();
    expect(reducedMotionBlock[0]).toMatch(/main,\s*\.content,\s*\.card\s*\{\s*animation:\s*none/);
  });
});

describe('dashboard/public/css/style.css — قواعد منع التمرير الأفقي على الجوال (QA حقيقي بـ Chromium)', () => {
  const fs = require('fs');
  const path = require('path');
  const CSS = fs.readFileSync(path.join(__dirname, '../dashboard/public/css/style.css'), 'utf8');
  const mobile = CSS.match(/@media \(max-width: 860px\) \{[\s\S]*?\n\}\n/)[0];

  test('الجداول (data-table و table) تتمرّر داخلياً وتكون containing block لعناصر .sr-only المطلقة', () => {
    expect(mobile).toMatch(/table\.data-table,\s*table\.table\s*\{[^}]*display:\s*block[^}]*position:\s*relative[^}]*overflow-x:\s*auto/);
  });

  test('صفوف .flex تلتف والحقول بعرض inline ما تتجاوز الشاشة', () => {
    expect(mobile).toMatch(/\.main \.flex\s*\{\s*flex-wrap:\s*wrap/);
    expect(mobile).toMatch(/\.main form input\[style\*="width"\]\s*\{\s*width:\s*100%\s*!important/);
  });

  test('النصوص الطويلة (code, p, عناوين) تنكسر بدل ما توسّع الصفحة', () => {
    expect(mobile).toMatch(/\.main code[^{]*\.card-title\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });

  test('شريط أدوات command-usage يلتف وزر CSV يستخدم margin-inline-start (يصلح RTL)', () => {
    const v = fs.readFileSync(path.join(__dirname, '../dashboard/views/admin/command-usage.ejs'), 'utf8');
    expect(v).toMatch(/flex-wrap/);
    expect(v).not.toMatch(/margin-left:auto/);
  });
});
