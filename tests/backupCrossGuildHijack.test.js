const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('POST /admin/backup/import — إصلاح خطف صف سيرفر آخر عبر id مُعاد استخدامه', () => {
  let db, tmpPath, app;

  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    const backupRoute = require('../dashboard/routes/admin/backup');
    app = await startTestApp(backupRoute, { db, setFlash: jest.fn() }, { guildId: 'guildAttacker' });
  });

  afterEach(async () => {
    await app.close();
    cleanupTestDb(tmpPath);
  });

  test('لا يخطف صف سيرفر آخر بنفس id — يدخل صف جديد بمعرف جديد بدل الكتابة فوقه', async () => {
    const victimInfo = db.db.prepare(`INSERT INTO panels (guild_id, name, channel_id) VALUES (?, ?, ?)`)
      .run('guildVictim', 'بانل-الضحية-الحقيقي', 'victim-channel');
    const victimPanelId = victimInfo.lastInsertRowid;

    const maliciousBackup = {
      tables: {
        panels: [{ id: victimPanelId, guild_id: 'guildVictim', name: 'بانل-المهاجم', channel_id: 'attacker-channel' }],
      },
    };

    await fetch(`${app.baseUrl}/admin/backup/import`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ backup_json: JSON.stringify(maliciousBackup) }),
    });

    const victimPanelAfter = db.db.prepare('SELECT * FROM panels WHERE id = ?').get(victimPanelId);
    expect(victimPanelAfter.guild_id).toBe('guildVictim');
    expect(victimPanelAfter.name).toBe('بانل-الضحية-الحقيقي');
    expect(victimPanelAfter.channel_id).toBe('victim-channel');

    const importedRow = db.db.prepare("SELECT * FROM panels WHERE name = ?").get('بانل-المهاجم');
    expect(importedRow).toBeTruthy();
    expect(importedRow.guild_id).toBe('guildAttacker'); // الحماية الأصلية (فرض guild_id) لسا شغالة
    expect(importedRow.id).not.toBe(victimPanelId); // بس بمعرف جديد كلياً، ما خطف صف الضحية
  });

  test('استرجاع شرعي لنفس السيرفر لبياناته هو — id يبقى كما هو بالضبط (لا تغيير بالسلوك الحالي)', async () => {
    const info = db.db.prepare(`INSERT INTO panels (guild_id, name, channel_id) VALUES (?, ?, ?)`)
      .run('guildAttacker', 'اسم قديم', 'old-channel');
    const panelId = info.lastInsertRowid;

    const legitBackup = {
      tables: {
        panels: [{ id: panelId, guild_id: 'guildAttacker', name: 'اسم مُحدَّث بعد الاسترجاع', channel_id: 'old-channel' }],
      },
    };

    await fetch(`${app.baseUrl}/admin/backup/import`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ backup_json: JSON.stringify(legitBackup) }),
    });

    const rowsWithThisId = db.db.prepare('SELECT * FROM panels WHERE id = ?').all(panelId);
    expect(rowsWithThisId).toHaveLength(1); // upsert حقيقي، ما تضاعف الصف
    expect(rowsWithThisId[0].name).toBe('اسم مُحدَّث بعد الاسترجاع');

    const totalPanelsForGuild = db.db.prepare('SELECT COUNT(*) c FROM panels WHERE guild_id = ?').get('guildAttacker').c;
    expect(totalPanelsForGuild).toBe(1); // ما انضاف صف زائد
  });

  test('استرجاع صف بـ id غير مستخدَم إطلاقاً بعد (مثلاً بعد حذف يدوي) — يحافظ على نفس id متل قبل', async () => {
    const legitBackup = { tables: { panels: [{ id: 9999, guild_id: 'guildAttacker', name: 'بانل مُسترجَع', channel_id: null }] } };

    await fetch(`${app.baseUrl}/admin/backup/import`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ backup_json: JSON.stringify(legitBackup) }),
    });

    const row = db.db.prepare('SELECT * FROM panels WHERE id = ?').get(9999);
    expect(row).toBeTruthy();
    expect(row.guild_id).toBe('guildAttacker');
    expect(row.name).toBe('بانل مُسترجَع');
  });

  test('panel_buttons: لا يخطف زر يتبع بانل آخر عبر نفس id', async () => {
    const victimPanel = db.db.prepare(`INSERT INTO panels (guild_id, name) VALUES (?, ?)`).run('guildAttacker', 'بانل الضحية');
    const attackerPanelInVictimGuild = db.db.prepare(`INSERT INTO panels (guild_id, name) VALUES (?, ?)`).run('guildAttacker', 'بانل ثاني بنفس السيرفر');

    const btnInfo = db.db.prepare(`INSERT INTO panel_buttons (panel_id, label, style, action_type, action_value, position) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(victimPanel.lastInsertRowid, 'زر الضحية الأصلي', 'Primary', 'send_message', 'نص', 0);
    const victimButtonId = btnInfo.lastInsertRowid;

    const backup = {
      tables: {
        panel_buttons: [{ id: victimButtonId, panel_id: attackerPanelInVictimGuild.lastInsertRowid, label: 'زر بديل', style: 'Danger', action_type: 'send_message', action_value: 'نص آخر', position: 0 }],
      },
    };

    await fetch(`${app.baseUrl}/admin/backup/import`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ backup_json: JSON.stringify(backup) }),
    });

    const originalButton = db.db.prepare('SELECT * FROM panel_buttons WHERE id = ?').get(victimButtonId);
    expect(originalButton.label).toBe('زر الضحية الأصلي'); // ما انكتب فوقه

    const newButton = db.db.prepare('SELECT * FROM panel_buttons WHERE panel_id = ?').get(attackerPanelInVictimGuild.lastInsertRowid);
    expect(newButton).toBeTruthy();
    expect(newButton.id).not.toBe(victimButtonId);
    expect(newButton.label).toBe('زر بديل');
  });
});
