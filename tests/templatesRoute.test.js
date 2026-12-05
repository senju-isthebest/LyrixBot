const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('GET /admin/templates/export.json — مسار حقيقي', () => {
  let db, tmpPath, app;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    db.db.prepare(`INSERT INTO panels (guild_id, name, channel_id, message_id, title) VALUES (?, ?, ?, ?, ?)`)
      .run('guildA', 'ترحيب', '111222333', '444555666', 'أهلاً بك');
    db.db.prepare(`INSERT INTO panels (guild_id, name, channel_id) VALUES (?, ?, ?)`).run('guildB', 'panel-b', '999');
    db.db.prepare(`INSERT INTO auto_responses (guild_id, trigger, response, match_type) VALUES (?, ?, ?, ?)`)
      .run('guildA', 'مرحبا', 'أهلاً وسهلاً', 'contains');

    const route = require('../dashboard/routes/admin/templates');
    app = await startTestApp(route, { db }, { guildId: 'guildA' });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('يصدّر فقط صفوف السيرفر الحالي (guildA)، بلا أي تسريب من guildB', async () => {
    const res = await fetch(`${app.baseUrl}/admin/templates/export.json?tables=panels,auto_responses`);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.kind).toBe('lyrixbot-guild-template');
    expect(body.tables.panels).toHaveLength(1);
    expect(body.tables.panels[0].name).toBe('ترحيب');
    expect(body.tables.auto_responses).toHaveLength(1);

    // ما فيه أي أثر لـ panel-b (تابع لـ guildB) بالملف المُصدَّر
    const allNames = body.tables.panels.map((p) => p.name);
    expect(allNames).not.toContain('panel-b');
  });

  test('يصفّر channel_id/message_id فعلياً بالملف المُصدَّر — بلا أي معرّف حرفي', async () => {
    const res = await fetch(`${app.baseUrl}/admin/templates/export.json?tables=panels`);
    const body = await res.json();
    expect(body.tables.panels[0].channel_id).toBeNull();
    expect(body.tables.panels[0].message_id).toBeNull();
    expect(body.tables.panels[0].title).toBe('أهلاً بك'); // النص العادي يبقى
  });

  test('panels تجيب panel_buttons تلقائياً حتى لو ما طُلبت صراحة', async () => {
    const info = db.db.prepare(`INSERT INTO panels (guild_id, name) VALUES (?, ?)`).run('guildA', 'panel-with-btn');
    db.db.prepare(`INSERT INTO panel_buttons (panel_id, label, style, action_type, action_value, position) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(info.lastInsertRowid, 'زر', 'Primary', 'send_message', 'أهلاً', 0);

    const res = await fetch(`${app.baseUrl}/admin/templates/export.json?tables=panels`);
    const body = await res.json();
    expect(Array.isArray(body.tables.panel_buttons)).toBe(true);
    expect(body.tables.panel_buttons.length).toBeGreaterThan(0);
  });

  test('يرفض التصدير بلا أي فئة محددة', async () => {
    const res = await fetch(`${app.baseUrl}/admin/templates/export.json`);
    expect(res.status).toBe(400);
  });
});

describe('POST /admin/templates/apply — مسار حقيقي', () => {
  let db, tmpPath, app, setFlash;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    setFlash = jest.fn();
    const route = require('../dashboard/routes/admin/templates');
    app = await startTestApp(route, { db, setFlash }, { guildId: 'guildTarget' });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('أمني: guild_id بالملف المرفوع يُتجاهل تماماً — يُفرض دائماً سيرفر الجلسة الحالي', async () => {
    const maliciousTemplate = {
      kind: 'lyrixbot-guild-template',
      tables: {
        auto_responses: [{ guild_id: 'someOtherGuildAdminDoesNotControl', trigger: 'x', response: 'y', match_type: 'exact' }],
      },
    };

    const res = await fetch(`${app.baseUrl}/admin/templates/apply`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ template_json: JSON.stringify(maliciousTemplate) }),
    });

    expect(res.status).toBe(302);
    const row = db.db.prepare('SELECT * FROM auto_responses WHERE trigger = ?').get('x');
    expect(row).toBeTruthy();
    expect(row.guild_id).toBe('guildTarget'); // لا "someOtherGuildAdminDoesNotControl"

    const leaked = db.db.prepare('SELECT * FROM auto_responses WHERE guild_id = ?').get('someOtherGuildAdminDoesNotControl');
    expect(leaked).toBeUndefined();
  });

  test('يطبّق قالباً صالحاً فعلياً ويرسل رسالة نجاح', async () => {
    const template = {
      kind: 'lyrixbot-guild-template',
      tables: { slowmode_automation: [{ guild_id: 'ignored', enabled: 1, msg_threshold: 10, window_seconds: 30, slowmode_seconds: 15, revert_after_seconds: 300 }] },
    };

    const res = await fetch(`${app.baseUrl}/admin/templates/apply`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ template_json: JSON.stringify(template) }),
    });

    expect(res.status).toBe(302);
    const row = db.db.prepare('SELECT * FROM slowmode_automation WHERE guild_id = ?').get('guildTarget');
    expect(row).toBeTruthy();
    expect(row.msg_threshold).toBe(10);
    expect(setFlash).toHaveBeenCalledWith(expect.anything(), 'success', expect.stringContaining('flash.templates.applied'));
  });

  test('JSON مشوّه يُعطي رسالة خطأ واضحة بدل رمي استثناء غير مُعالَج', async () => {
    const res = await fetch(`${app.baseUrl}/admin/templates/apply`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ template_json: '{not valid json' }),
    });
    expect(res.status).toBe(302);
    expect(setFlash).toHaveBeenCalledWith(expect.anything(), 'error', expect.any(String));
  });
});

describe('تكامل كامل: تصدير من سيرفر A ثم تطبيق فعلي على سيرفر B عبر المسارات الحقيقية', () => {
  let db, tmpPath, appA, appB;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    db.db.prepare(`INSERT INTO panels (guild_id, name, channel_id, message_id, title, color) VALUES (?, ?, ?, ?, ?, ?)`)
      .run('guildSource', 'إعلانات', '1111', '2222', 'قناة الإعلانات', 'FF0000');
    const btnInfo = db.db.prepare('SELECT id FROM panels WHERE guild_id = ?').get('guildSource');
    db.db.prepare(`INSERT INTO panel_buttons (panel_id, label, style, action_type, action_value, position) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(btnInfo.id, 'اشترك', 'Success', 'add_role', '9999999999', 0);

    const route = require('../dashboard/routes/admin/templates');
    appA = await startTestApp(route, { db }, { guildId: 'guildSource' });
    appB = await startTestApp(route, { db, setFlash: jest.fn() }, { guildId: 'guildDestination' });
  });

  afterEach(async () => {
    await appA.close();
    await appB.close();
    cleanupTestDb(tmpPath);
  });

  test('اللوحة وزرارها ينتقلون فعلياً لسيرفر آخر، بدون channel_id/message_id/action_value القديمة، وبـ id جديد كلياً', async () => {
    const exportRes = await fetch(`${appA.baseUrl}/admin/templates/export.json?tables=panels`);
    const exportedJson = await exportRes.text();

    const applyRes = await fetch(`${appB.baseUrl}/admin/templates/apply`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ template_json: exportedJson }),
    });
    expect(applyRes.status).toBe(302);

    const originalPanel = db.db.prepare('SELECT * FROM panels WHERE guild_id = ?').get('guildSource');
    const newPanel = db.db.prepare('SELECT * FROM panels WHERE guild_id = ?').get('guildDestination');

    expect(newPanel).toBeTruthy();
    expect(newPanel.id).not.toBe(originalPanel.id); // id جديد كلياً، ما انسرقت ملكية صف guildSource
    expect(newPanel.channel_id).toBeNull();
    expect(newPanel.message_id).toBeNull();
    expect(newPanel.title).toBe('قناة الإعلانات');
    expect(newPanel.color).toBe('FF0000');

    const newButton = db.db.prepare('SELECT * FROM panel_buttons WHERE panel_id = ?').get(newPanel.id);
    expect(newButton).toBeTruthy();
    expect(newButton.action_value).toBe(''); // معرّف الرتبة القديم اتصفّر
    expect(newButton.label).toBe('اشترك');

    // والأصل بسيرفر المصدر لسا سليم بلا أي تغيير
    expect(originalPanel.guild_id).toBe('guildSource');
    expect(originalPanel.channel_id).toBe('1111');
  });
});
