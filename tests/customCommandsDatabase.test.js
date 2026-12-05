const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('utils/database — الأوامر المخصصة بلا كود (custom_commands)', () => {
  let db, tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('ينشئ أمراً ويقرأه بنفس البيانات، والمصفوفات JSON مُحلَّلة فعلياً (لا نص خام)', () => {
    const id = db.createCustomCommand('guildA', {
      trigger_word: 'RULES', response_type: 'text', response_text: 'اقرأ {channel}',
      allowed_channel_ids: ['111'], allowed_role_ids: [], enabled: true,
    });
    const cmd = db.getCustomCommand(id, 'guildA');
    expect(cmd.trigger_word).toBe('rules'); // حروف صغيرة دائماً
    expect(Array.isArray(cmd.allowed_channel_ids)).toBe(true);
    expect(cmd.allowed_channel_ids).toEqual(['111']);
  });

  test('trigger_word مكرر بنفس السيرفر يُرفض بخطأ واضح، لا استثناء غير مُعالَج', () => {
    db.createCustomCommand('guildA', { trigger_word: 'hi', response_text: 'x' });
    const result = db.createCustomCommand('guildA', { trigger_word: 'HI', response_text: 'y' }); // نفس الكلمة بحروف مختلفة
    expect(result).toEqual({ error: 'duplicate_trigger' });
    expect(db.getCustomCommands('guildA')).toHaveLength(1); // ما تكرر
  });

  test('نفس trigger_word مسموح بسيرفرين مختلفين (لا تعارض عبر السيرفرات)', () => {
    const idA = db.createCustomCommand('guildA', { trigger_word: 'hi', response_text: 'x' });
    const idB = db.createCustomCommand('guildB', { trigger_word: 'hi', response_text: 'y' });
    expect(typeof idA).toBe('number');
    expect(typeof idB).toBe('number');
  });

  test('getCustomCommandByTrigger غير حسّاس لحالة الأحرف بالبحث', () => {
    db.createCustomCommand('guildA', { trigger_word: 'welcome', response_text: 'أهلاً' });
    expect(db.getCustomCommandByTrigger('guildA', 'WELCOME')).toBeTruthy();
    expect(db.getCustomCommandByTrigger('guildA', 'welcome')).toBeTruthy();
    expect(db.getCustomCommandByTrigger('guildA', 'nonexistent')).toBeUndefined();
  });

  test('تعديل/حذف أمر بسيرفر خاطئ يفشل بأمان بدل التأثير على سيرفر آخر', () => {
    const id = db.createCustomCommand('guildA', { trigger_word: 'x', response_text: 'y' });
    const updateResult = db.updateCustomCommand(id, 'guildB', { trigger_word: 'hacked', response_text: 'z' });
    expect(updateResult).toEqual({ error: 'not_found' });
    expect(db.getCustomCommand(id, 'guildA').trigger_word).toBe('x'); // ما تغيّر

    expect(db.deleteCustomCommand(id, 'guildB')).toBe(false);
    expect(db.getCustomCommand(id, 'guildA')).toBeTruthy(); // لسا موجود
  });

  test('تعديل شرعي بنفس السيرفر يغيّر trigger_word بأمان (يتحقق من التكرار بالتحديث برضو)', () => {
    db.createCustomCommand('guildA', { trigger_word: 'existing', response_text: 'a' });
    const id2 = db.createCustomCommand('guildA', { trigger_word: 'other', response_text: 'b' });

    const conflictResult = db.updateCustomCommand(id2, 'guildA', { trigger_word: 'existing', response_text: 'b' });
    expect(conflictResult).toEqual({ error: 'duplicate_trigger' });
  });

  test('incrementCustomCommandUses يزيد العداد فعلياً، بلا حاجة guild_id (id فريد عالمياً)', () => {
    const id = db.createCustomCommand('guildA', { trigger_word: 'x', response_text: 'y' });
    db.incrementCustomCommandUses(id);
    db.incrementCustomCommandUses(id);
    expect(db.getCustomCommand(id, 'guildA').uses_count).toBe(2);
  });
});
