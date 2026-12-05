const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('utils/setupCompletion — computeSetupCompletion (مصدر حقيقة مشترك)', () => {
  let db, tmpPath;
  let computeSetupCompletion;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    jest.resetModules();
    ({ computeSetupCompletion } = require('../utils/setupCompletion'));
  });

  afterEach(() => {
    cleanupTestDb(tmpPath);
  });

  test('سيرفر جديد كلياً (بلا أي إعداد) = 0% تقريباً وكل شي بقائمة missing (كمفاتيح ترجمة)', () => {
    const { percent, missing } = computeSetupCompletion('freshGuild', false);
    expect(percent).toBe(0);
    expect(missing).toContain('branding');
    expect(missing.length).toBe(6); // 5 إعدادات جوهرية + البراندنج
  });

  test('سيرفر معد بالكامل (كل الإعدادات الجوهرية + البراندنج) = 100%', () => {
    db.setConfigOverride('doneGuild', 'TICKET_CATEGORY_ID', '111');
    db.setConfigOverride('doneGuild', 'MODERATION_ROLE_IDS', ['222']);
    db.setConfigOverride('doneGuild', 'ALLOWED_ADMIN_ROLE_IDS', ['333']);
    db.setConfigOverride('doneGuild', 'SUGGESTIONS_CHANNEL_ID', '444');
    db.setConfigOverride('doneGuild', 'APPLICATION_REVIEWER_ROLE_ID', '555');

    const { percent, missing } = computeSetupCompletion('doneGuild', true);
    expect(percent).toBe(100);
    expect(missing).toEqual([]);
  });

  test('إعداد جزئي: النسبة تعكس فعلياً عدد العناصر الناقصة، لا فقط 0 أو 100', () => {
    db.setConfigOverride('partialGuild', 'TICKET_CATEGORY_ID', '111');
    db.setConfigOverride('partialGuild', 'MODERATION_ROLE_IDS', ['222']);
    // الباقي (3 إعدادات + البراندنج) غير مضبوط

    const { percent, missing } = computeSetupCompletion('partialGuild', false);
    // 2 من 6 مكتمل = 33% تقريباً
    expect(percent).toBeGreaterThan(0);
    expect(percent).toBeLessThan(100);
    expect(missing).not.toContain('ticketSystem');
    expect(missing).toContain('suggestionsChannel');
    expect(missing).toContain('branding');
  });

  test('مصفوفة فاضية بإعداد يُعامَل كـ"غير مضبوط" (مو مجرد وجود المفتاح)', () => {
    db.setConfigOverride('emptyArrayGuild', 'MODERATION_ROLE_IDS', []); // مصفوفة فاضية صراحة
    const { missing } = computeSetupCompletion('emptyArrayGuild', false);
    expect(missing).toContain('moderationRoles');
  });

  test('سيرفران مختلفان لا يتأثر أحدهما بإعدادات الآخر (عزل حسب guildId)', () => {
    db.setConfigOverride('guildX', 'TICKET_CATEGORY_ID', '999');
    const resultX = computeSetupCompletion('guildX', false);
    const resultY = computeSetupCompletion('guildY', false);
    expect(resultX.missing).not.toContain('ticketSystem');
    expect(resultY.missing).toContain('ticketSystem');
  });

  test('كل مفتاح ترجمة محتمل بـ missing[] له فعلاً ترجمة بالـ3 لغات (لا مفتاح ناقص)', () => {
    const en = require('../dashboard/locales/en.json');
    const ar = require('../dashboard/locales/ar.json');
    const fr = require('../dashboard/locales/fr.json');
    const { missing } = computeSetupCompletion('freshGuild', false); // كل شيء ناقص = كل المفاتيح الممكنة
    for (const key of missing) {
      const tKey = `common.setupMissing.${key}`;
      expect(en[tKey]).toBeTruthy();
      expect(ar[tKey]).toBeTruthy();
      expect(fr[tKey]).toBeTruthy();
    }
  });
});

describe('utils/setupCompletion — computeSetupChecklist (المعالج الكامل)', () => {
  let db, tmpPath;
  let computeSetupChecklist;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    jest.resetModules();
    ({ computeSetupChecklist } = require('../utils/setupCompletion'));
  });

  afterEach(() => cleanupTestDb(tmpPath));

  test('يشمل الآن ALLOWED_ADMIN_ROLE_IDS و APPLICATION_REVIEWER_ROLE_ID — كانا غائبين تماماً عن المعالج قبل', () => {
    const { groups } = computeSetupChecklist('freshGuild');
    const allLabelKeys = groups.flatMap(g => g.items.map(i => i.labelKey));
    expect(allLabelKeys).toContain('dashboardAdminRoles');
    expect(allLabelKeys).toContain('applicationReviewerRole');
  });

  test('كل عنصر يستخدم labelKey (مفتاح ترجمة) لا نص خام — يمنع رجوع باگ "عربي ثابت مهما كانت اللغة"', () => {
    const { groups } = computeSetupChecklist('freshGuild');
    for (const g of groups) {
      expect(typeof g.groupKey).toBe('string');
      expect(g.groupKey).not.toMatch(/[\u0600-\u06FF]/); // بلا حروف عربية بمفتاح المجموعة نفسه
      for (const item of g.items) {
        expect(typeof item.labelKey).toBe('string');
        expect(item.labelKey).not.toMatch(/[\u0600-\u06FF]/);
      }
    }
  });

  test('كل labelKey/groupKey له فعلاً ترجمة بكل ملفات اللغة الثلاثة (لا مفتاح ناقص)', () => {
    const en = require('../dashboard/locales/en.json');
    const ar = require('../dashboard/locales/ar.json');
    const fr = require('../dashboard/locales/fr.json');
    const { groups } = computeSetupChecklist('freshGuild');
    for (const g of groups) {
      const groupTKey = `admin.setupWizard.group.${g.groupKey}`;
      expect(en[groupTKey]).toBeTruthy();
      expect(ar[groupTKey]).toBeTruthy();
      expect(fr[groupTKey]).toBeTruthy();
      for (const item of g.items) {
        const itemTKey = `admin.setupWizard.item.${item.labelKey}`;
        expect(en[itemTKey]).toBeTruthy();
        expect(ar[itemTKey]).toBeTruthy();
        expect(fr[itemTKey]).toBeTruthy();
      }
    }
  });

  test('نفس دالة isSet المستخدمة بالملخص المختصر بالضبط — إعداد ALLOWED_ADMIN_ROLE_IDS ينعكس بالاثنين معاً', () => {
    const { computeSetupCompletion } = require('../utils/setupCompletion');
    db.setConfigOverride('g1', 'ALLOWED_ADMIN_ROLE_IDS', ['role1']);

    const compact = computeSetupCompletion('g1', false);
    const full = computeSetupChecklist('g1');
    expect(compact.missing).not.toContain('Dashboard admin roles');
    const item = full.groups.flatMap(g => g.items).find(i => i.labelKey === 'dashboardAdminRoles');
    expect(item.done).toBe(true);
  });

  test('doneItems/totalItems/percent متسقة رياضياً', () => {
    db.setConfigOverride('g2', 'TICKET_CATEGORY_ID', '111');
    db.setConfigOverride('g2', 'MODERATION_ROLE_IDS', ['222']);
    const { groups, doneItems, totalItems, percent } = computeSetupChecklist('g2');
    const actualDone = groups.flatMap(g => g.items).filter(i => i.done).length;
    expect(actualDone).toBe(doneItems);
    expect(Math.round((doneItems / totalItems) * 100)).toBe(percent);
  });
});
