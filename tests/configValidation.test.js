const { validateConfigField } = require('../utils/configValidation');

const R1 = '100000000000000001';
const R2 = '100000000000000002';
const C1 = '200000000000000001';
const ctxKnown = { guildRoleIds: new Set([R1]), guildChannelIds: new Set([C1]) };
const ctxUnknown = { guildRoleIds: null, guildChannelIds: null }; // تعذّر التحقق من العضوية (فشل API)

describe('number', () => {
  const f = (over = {}) => ({ key: 'X', type: 'number', ...over });
  test('فاضي → رجوع للافتراضي (ok, value:\'\')', () => {
    expect(validateConfigField(f(), '', {})).toEqual({ ok: true, value: '' });
    expect(validateConfigField(f(), '   ', {})).toEqual({ ok: true, value: '' });
  });
  test('undefined → skip (لا تغيير، الفورم ما أرسل الحقل)', () => {
    expect(validateConfigField(f(), undefined, {})).toEqual({ skip: true });
  });
  test('رقم صالح', () => {
    expect(validateConfigField(f(), '42', {})).toEqual({ ok: true, value: 42 });
    expect(validateConfigField(f({ min: 0 }), '0', {})).toEqual({ ok: true, value: 0 });
  });
  test('نص غير رقمي (مثل "abc") يُرفض صراحة — لا يمرّ كـ NaN بصمت', () => {
    expect(validateConfigField(f(), 'abc', {})).toEqual({ ok: false, reason: 'not_a_number' });
    expect(validateConfigField(f(), 'Infinity', {})).toEqual({ ok: false, reason: 'not_a_number' });
  });
  test('integer: يرفض كسري', () => {
    expect(validateConfigField(f({ integer: true }), '1.5', {})).toEqual({ ok: false, reason: 'not_an_integer' });
    expect(validateConfigField(f({ integer: true }), '1', {})).toEqual({ ok: true, value: 1 });
  });
  test('min/max', () => {
    expect(validateConfigField(f({ min: 1 }), '0', {})).toEqual({ ok: false, reason: 'below_min' });
    expect(validateConfigField(f({ max: 10 }), '11', {})).toEqual({ ok: false, reason: 'above_max' });
    expect(validateConfigField(f({ min: 1, max: 10 }), '5', {})).toEqual({ ok: true, value: 5 });
  });

  describe('الحدود الفعلية بالمانيفست تمنع الأخطاء الحقيقية اللي اكتُشفت بالتدقيق', () => {
    test('ANTINUKE_ROLE_DELETE_THRESHOLD: قيمة ≤0 كانت تجعل الحماية تُفعَّل من أول حذف رتبة — الحد الأدنى 1 يرفضها', () => {
      const field = { key: 'ANTINUKE_ROLE_DELETE_THRESHOLD', type: 'number', integer: true, min: 1 };
      expect(validateConfigField(field, '0', {}).ok).toBe(false);
      expect(validateConfigField(field, '-3', {}).ok).toBe(false);
      expect(validateConfigField(field, '1', {}).ok).toBe(true);
    });
    test('GLOBAL_RATE_LIMIT_MAX: قيمة ≤0 كانت تقفل كل أوامر السيرفر (DoS ذاتي) — الحد الأدنى 1 يرفضها', () => {
      const field = { key: 'GLOBAL_RATE_LIMIT_MAX', type: 'number', integer: true, min: 1 };
      expect(validateConfigField(field, '0', {}).ok).toBe(false);
      expect(validateConfigField(field, '-1', {}).ok).toBe(false);
    });
    test('GLOBAL_RATE_LIMIT_WINDOW_SECONDS: نافذة سالبة كانت تعطّل تحديد المعدّل بصمت', () => {
      const field = { key: 'GLOBAL_RATE_LIMIT_WINDOW_SECONDS', type: 'number', integer: true, min: 1 };
      expect(validateConfigField(field, '-5', {}).ok).toBe(false);
    });
    test('DATA_RETENTION_DAYS: قيمة كسرية كانت تجعل مهمة الحذف اليومية تمسح البيانات فوراً تقريباً', () => {
      const field = { key: 'DATA_RETENTION_DAYS', type: 'number', integer: true, min: 0 };
      expect(validateConfigField(field, '0.001', {}).ok).toBe(false);
      expect(validateConfigField(field, '0', {}).ok).toBe(true); // 0 = معطّل، سلوك موجود يجب الحفاظ عليه
      expect(validateConfigField(field, '30', {}).ok).toBe(true);
    });
  });
});

describe('role / channel (مفرد)', () => {
  const roleField = { key: 'X', type: 'role' };
  const chanField = { key: 'X', type: 'channel' };
  test('فاضي → رجوع للافتراضي', () => {
    expect(validateConfigField(roleField, '', {})).toEqual({ ok: true, value: '' });
  });
  test('نص عشوائي (ليس snowflake) يُرفض', () => {
    expect(validateConfigField(roleField, 'not-an-id', ctxUnknown)).toEqual({ ok: false, reason: 'not_a_snowflake' });
    expect(validateConfigField(roleField, '123', ctxUnknown)).toEqual({ ok: false, reason: 'not_a_snowflake' }); // قصير جداً
  });
  test('شكل صالح لكن تعذّر التحقق من العضوية (فشل API) → يُقبل شكلياً (لا يقفل الأدمن)', () => {
    expect(validateConfigField(roleField, R2, ctxUnknown)).toEqual({ ok: true, value: R2 });
  });
  test('عضوية معروفة: رتبة من سيرفر آخر (ليست بقائمة رتب هذا السيرفر) تُرفض', () => {
    expect(validateConfigField(roleField, R2, ctxKnown)).toEqual({ ok: false, reason: 'not_in_guild' });
    expect(validateConfigField(chanField, C1 + '9', ctxKnown)).toEqual({ ok: false, reason: 'not_in_guild' });
  });
  test('رتبة/روم فعلاً بهذا السيرفر يُقبل', () => {
    expect(validateConfigField(roleField, R1, ctxKnown)).toEqual({ ok: true, value: R1 });
    expect(validateConfigField(chanField, C1, ctxKnown)).toEqual({ ok: true, value: C1 });
  });
});

describe('roleList / channelList', () => {
  const field = { key: 'X', type: 'roleList' };
  test('من <select multiple> (مصفوفة أصلاً)', () => {
    expect(validateConfigField(field, [R1], ctxKnown)).toEqual({ ok: true, value: [R1] });
  });
  test('fallback نصي بفواصل (توافق خلفي)', () => {
    expect(validateConfigField(field, `${R1}, ${R1}`, ctxUnknown)).toEqual({ ok: true, value: [R1, R1] });
  });
  test('عنصر واحد فاسد يرفض القائمة كلها (لا حفظ جزئي صامت لقائمة صلاحيات)', () => {
    const r = validateConfigField(field, [R1, 'garbage'], ctxUnknown);
    expect(r.ok).toBe(false);
    expect(r.badIds).toEqual(['garbage']);
  });
  test('عضوية معروفة: عنصر من سيرفر آخر يُرفض', () => {
    expect(validateConfigField(field, [R1, R2], ctxKnown).ok).toBe(false);
  });
  test('فاضية تماماً → مصفوفة فاضية (يمسح القائمة، سلوك موجود)', () => {
    expect(validateConfigField(field, [], ctxKnown)).toEqual({ ok: true, value: [] });
  });
});

describe('text وbolean', () => {
  test('text: يُقص وبدون تحقق شكلي', () => {
    expect(validateConfigField({ key: 'X', type: 'text' }, '  abc  ', {})).toEqual({ ok: true, value: 'abc' });
  });
  test('boolean: يُترك للراوت (مسار منفصل بحقل hidden مرافق)', () => {
    expect(validateConfigField({ key: 'X', type: 'boolean' }, '1', {})).toEqual({ skip: true });
  });
});
