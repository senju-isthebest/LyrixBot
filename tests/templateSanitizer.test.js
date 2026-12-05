const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const {
  buildTemplate, previewTemplate, applyTemplate, sanitizeRow,
} = require('../utils/templateSanitizer');

describe('templateSanitizer — sanitizeRow (وحدة، بلا قاعدة بيانات)', () => {
  test('يصفّر معرّفات ديسكورد الحرفية (channel/role/message) ويحذف id', () => {
    const { row, clearedFields } = sanitizeRow('panels', {
      id: 42, guild_id: 'g1', name: 'ترحيب', channel_id: '111', message_id: '222', title: 'أهلاً',
    });
    expect(row.id).toBeUndefined();
    expect(row.channel_id).toBeNull();
    expect(row.message_id).toBeNull();
    expect(row.title).toBe('أهلاً'); // النص العادي يبقى كما هو
    expect(clearedFields.sort()).toEqual(['channel_id', 'message_id']);
  });

  test('يفرّغ مصفوفات JSON من المعرّفات (command_settings)', () => {
    const { row, clearedFields } = sanitizeRow('command_settings', {
      command_name: 'ban', guild_id: 'g1', enabled: 1, allowed_channel_ids: '["1","2"]', allowed_role_ids: '[]',
    });
    expect(JSON.parse(row.allowed_channel_ids)).toEqual([]);
    expect(clearedFields).toContain('allowed_channel_ids');
    expect(clearedFields).not.toContain('allowed_role_ids'); // كانت فاضية أصلاً
  });

  test('auto_responses بلا أي معرّفات — يبقى بلا تغيير (محتوى نصي بحت)', () => {
    const { row, clearedFields } = sanitizeRow('auto_responses', {
      id: 5, guild_id: 'g1', trigger: 'مرحبا', response: 'أهلاً بك!', match_type: 'contains',
    });
    expect(row.trigger).toBe('مرحبا');
    expect(row.id).toBeUndefined();
    expect(clearedFields).toEqual([]);
  });

  test('webhook_relays: يصفّر الرابط ويعطّل الصف افتراضياً (سر حي خاص بالمصدر)', () => {
    const { row } = sanitizeRow('webhook_relays', {
      id: 3, guild_id: 'g1', url: 'https://discord.com/api/webhooks/xxx/yyy', enabled: 1, label: 'إشعارات',
    });
    expect(row.url).toBe('');
    expect(row.enabled).toBe(0);
    expect(row.label).toBe('إشعارات');
  });

  test('panel_buttons: يصفّر action_value فقط لأنواع الرتب، يترك send_message كما هو', () => {
    const roleBtn = sanitizeRow('panel_buttons', { id: 1, panel_id: 9, action_type: 'add_role', action_value: '555' });
    expect(roleBtn.row.action_value).toBe('');

    const msgBtn = sanitizeRow('panel_buttons', { id: 2, panel_id: 9, action_type: 'send_message', action_value: 'أهلاً بك بالسيرفر' });
    expect(msgBtn.row.action_value).toBe('أهلاً بك بالسيرفر');
  });
});

describe('templateSanitizer — previewTemplate (وحدة)', () => {
  test('يحسب ملخصاً صحيحاً ويتجاهل الجداول غير المعروفة بأمان', () => {
    const template = {
      tables: {
        auto_responses: [{ id: 1, guild_id: 'g1', trigger: 'a', response: 'b' }],
        panels: [{ id: 1, guild_id: 'g1', channel_id: '111', name: 'x' }],
        not_a_real_table: [{ whatever: 1 }],
      },
    };
    const { summary, skippedTables } = previewTemplate(template);
    expect(skippedTables).toEqual(['not_a_real_table']);
    const panelsSummary = summary.find((s) => s.table === 'panels');
    expect(panelsSummary.rowCount).toBe(1);
    expect(panelsSummary.clearedFieldCounts.channel_id).toBe(1);
  });

  test('يرمي خطأ واضح لصيغة قالب غير صحيحة', () => {
    expect(() => previewTemplate({})).toThrow('صيغة قالب غير صحيحة');
    expect(() => previewTemplate(null)).toThrow('صيغة قالب غير صحيحة');
  });
});

describe('templateSanitizer — applyTemplate (تكامل، قاعدة بيانات حقيقية)', () => {
  let db, tmpPath;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
  });

  afterEach(() => {
    cleanupTestDb(tmpPath);
  });

  test('يطبّق على سيرفر مختلف تماماً بدون أي معرّفات ديسكورد متسربة من المصدر', () => {
    db.db.prepare(`INSERT INTO panels (guild_id, name, channel_id, message_id, title) VALUES (?, ?, ?, ?, ?)`)
      .run('guildA', 'panel-a', '111', '222', 'عنوان أ');

    const sourceRows = db.db.prepare('SELECT * FROM panels WHERE guild_id = ?').all('guildA');
    const template = buildTemplate({ guildId: 'guildA', guildName: 'سيرفر أ', tables: { panels: sourceRows } });

    // القالب المُصدَّر يجب ألا يحتوي أي channel_id/message_id حرفي
    expect(template.tables.panels[0].channel_id).toBeNull();
    expect(template.tables.panels[0].message_id).toBeNull();

    const { inserted, skipped } = applyTemplate(db.db, 'guildB', template);
    expect(inserted.panels).toBe(1);
    expect(skipped.panels || 0).toBe(0);

    const guildBPanels = db.db.prepare('SELECT * FROM panels WHERE guild_id = ?').all('guildB');
    expect(guildBPanels).toHaveLength(1);
    expect(guildBPanels[0].channel_id).toBeNull();
    expect(guildBPanels[0].name).toBe('panel-a');
  });

  test('لا يخطف صف السيرفر المصدر الأصلي — نفس id لا يُعاد استخدامه/الكتابة فوقه', () => {
    const info = db.db.prepare(`INSERT INTO panels (guild_id, name, channel_id) VALUES (?, ?, ?)`)
      .run('guildA', 'panel-original', '111');
    const originalId = info.lastInsertRowid;

    const sourceRows = db.db.prepare('SELECT * FROM panels WHERE guild_id = ?').all('guildA');
    const template = buildTemplate({ guildId: 'guildA', tables: { panels: sourceRows } });

    applyTemplate(db.db, 'guildB', template);

    const originalRow = db.db.prepare('SELECT * FROM panels WHERE id = ?').get(originalId);
    expect(originalRow).toBeTruthy();
    expect(originalRow.guild_id).toBe('guildA');
    expect(originalRow.name).toBe('panel-original');

    // وسيرفر B عنده صف جديد منفصل تماماً (id مختلف)
    const guildBRow = db.db.prepare('SELECT * FROM panels WHERE guild_id = ?').get('guildB');
    expect(guildBRow).toBeTruthy();
    expect(guildBRow.id).not.toBe(originalId);
  });

  test('يعيد ربط panel_buttons بمعرّف panels الجديد المُولّد بالسيرفر الهدف، لا القديم', () => {
    const panelInfo = db.db.prepare(`INSERT INTO panels (guild_id, name) VALUES (?, ?)`).run('guildA', 'panel-with-buttons');
    const oldPanelId = panelInfo.lastInsertRowid;
    db.db.prepare(`INSERT INTO panel_buttons (panel_id, label, style, action_type, action_value, position) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(oldPanelId, 'انضم', 'Success', 'add_role', '999', 0);

    const panelsRows = db.db.prepare('SELECT * FROM panels WHERE guild_id = ?').all('guildA');
    const buttonsRows = db.db.prepare(`
      SELECT pb.* FROM panel_buttons pb JOIN panels p ON p.id = pb.panel_id WHERE p.guild_id = ?
    `).all('guildA');

    const template = buildTemplate({ guildId: 'guildA', tables: { panels: panelsRows, panel_buttons: buttonsRows } });

    const { inserted } = applyTemplate(db.db, 'guildB', template);
    expect(inserted.panels).toBe(1);
    expect(inserted.panel_buttons).toBe(1);

    const newPanel = db.db.prepare('SELECT * FROM panels WHERE guild_id = ?').get('guildB');
    const newButton = db.db.prepare('SELECT * FROM panel_buttons WHERE panel_id = ?').get(newPanel.id);
    expect(newButton).toBeTruthy();
    expect(newButton.panel_id).not.toBe(oldPanelId);
    expect(newButton.action_value).toBe(''); // معرّف رتبة مصفّر
    expect(newButton.label).toBe('انضم');
  });

  test('command_settings (مفتاح طبيعي مركّب): upsert آمن بدون أي id بالأصل', () => {
    const template = buildTemplate({
      guildId: 'guildA',
      tables: {
        command_settings: [{ command_name: 'ban', guild_id: 'guildA', enabled: 1, allowed_channel_ids: '["1"]', allowed_role_ids: '[]', cooldown_seconds: 5 }],
      },
    });

    applyTemplate(db.db, 'guildB', template);
    const row = db.db.prepare('SELECT * FROM command_settings WHERE guild_id = ? AND command_name = ?').get('guildB', 'ban');
    expect(row.cooldown_seconds).toBe(5);
    expect(JSON.parse(row.allowed_channel_ids)).toEqual([]);

    // تطبيق ثانٍ لا يكرر الصف (upsert صحيح على المفتاح الطبيعي)
    applyTemplate(db.db, 'guildB', template);
    const count = db.db.prepare('SELECT COUNT(*) c FROM command_settings WHERE guild_id = ?').get('guildB').c;
    expect(count).toBe(1);
  });

  test('يتجاهل صفوف الجداول غير المعروفة بأمان بدل رمي خطأ', () => {
    const { inserted, skipped } = applyTemplate(db.db, 'guildB', { tables: { not_real: [{ x: 1 }] } });
    expect(inserted.not_real).toBeUndefined();
    expect(skipped.not_real).toBe(1);
  });

  test('webhook_relays: url NOT NULL بقاعدة البيانات — يجب أن يُدرج فعلياً لا يُتجاهل بصمت', () => {
    const template = buildTemplate({
      guildId: 'guildA',
      tables: {
        webhook_relays: [{ id: 1, guild_id: 'guildA', url: 'https://discord.com/api/webhooks/x/y', events: '["ticket"]', label: 'تذاكر', enabled: 1 }],
      },
    });
    const { inserted, skipped } = applyTemplate(db.db, 'guildB', template);
    expect(skipped.webhook_relays || 0).toBe(0);
    expect(inserted.webhook_relays).toBe(1);

    const row = db.db.prepare('SELECT * FROM webhook_relays WHERE guild_id = ?').get('guildB');
    expect(row.url).toBe(''); // فُرّغ لا null (يخالف NOT NULL لو كان null)
    expect(row.enabled).toBe(0); // معطّل افتراضياً لحين إعادة الضبط
  });
});
