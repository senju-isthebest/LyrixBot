const Database = require('better-sqlite3');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

describe('claimUnpublishedAcceptedApplications (قاعدة بيانات حقيقية)', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  function accepted(guildId, user) {
    const id = db.createApplication(user, guildId, 'staff', { q: 'a' });
    db.db.prepare("UPDATE applications SET status='accepted', reviewed_at=datetime('now') WHERE id=?").run(id);
    return id;
  }

  test('مطالبة ثانية تحصل على لا شيء (لا تكرار)', () => {
    accepted('guildA', 'u1'); accepted('guildA', 'u2');
    expect(db.claimUnpublishedAcceptedApplications('guildA')).toHaveLength(2);
    expect(db.claimUnpublishedAcceptedApplications('guildA')).toHaveLength(0);
  });

  test('عملية ثانية (اتصال ثانٍ بنفس الملف) لا تستطيع مطالبة صف طُولب به', () => {
    const id = accepted('guildA', 'u1');
    const other = new Database(tmpPath);
    try {
      expect(db.claimUnpublishedAcceptedApplications('guildA').map(r => r.id)).toEqual([id]);
      const changes = other.prepare("UPDATE applications SET published=1 WHERE id=? AND guild_id='guildA' AND status='accepted' AND published=0").run(id).changes;
      expect(changes).toBe(0);
    } finally { other.close(); }
  });

  test('release يعيد الصف قابلاً للنشر؛ ولا يمسّ سيرفراً آخر', () => {
    const a = accepted('guildA', 'u1'); const b = accepted('guildB', 'u2');
    expect(db.claimUnpublishedAcceptedApplications('guildA').map(r => r.id)).toEqual([a]);
    db.releaseApplicationsClaim([a, b], 'guildA'); // b لسيرفر آخر: ما ينفع يتأثر
    expect(db.getUnpublishedAcceptedApplications('guildA').map(r => r.id)).toEqual([a]);
    expect(db.claimUnpublishedAcceptedApplications('guildB').map(r => r.id)).toEqual([b]);
    expect(db.claimUnpublishedAcceptedApplications('guildA').map(r => r.id)).toEqual([a]); // نعيد المطالبة بـ a
    db.releaseApplicationsClaim([a], 'guildB');
    expect(db.getUnpublishedAcceptedApplications('guildA')).toHaveLength(0);
  });

  test('المطالبة لا تلمس سيرفراً آخر ولا الطلبات غير المقبولة', () => {
    const a = accepted('guildA', 'u1');
    const pending = db.createApplication('u9', 'guildA', 'staff', {});
    const b = accepted('guildB', 'u2');
    expect(db.claimUnpublishedAcceptedApplications('guildA').map(r => r.id)).toEqual([a]);
    expect(db.db.prepare('SELECT published FROM applications WHERE id=?').get(pending).published).toBe(0);
    expect(db.db.prepare('SELECT published FROM applications WHERE id=?').get(b).published).toBe(0);
  });

  test('markApplicationsPublished مقيَّد بالسيرفر', () => {
    const b = accepted('guildB', 'u2');
    db.markApplicationsPublished([b], 'guildA');
    expect(db.db.prepare('SELECT published FROM applications WHERE id=?').get(b).published).toBe(0);
  });
});

describe('POST /admin/applications/publish — ضغطتان متزامنتان (HTTP حقيقي)', () => {
  let db, tmpPath, app, sends, failSend;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    for (const u of ['u1', 'u2']) {
      const id = db.createApplication(u, 'guildA', 'staff', {});
      db.db.prepare("UPDATE applications SET status='accepted', reviewed_at=datetime('now') WHERE id=?").run(id);
    }
    sends = 0; failSend = false;
    const applyConfig = require('../utils/applyConfig');
    applyConfig.PublicResultsChannelId = '900000000000000001';
    const chan = applyConfig.getResultsChannelId('guildA');
    const discordApi = {
      getGuildChannels: async () => [{ id: String(chan) }],
      sendChannelMessage: async () => { sends++; await new Promise(r => setTimeout(r, 60)); if (failSend) throw new Error('403 Missing Access'); return { id: 'm' }; },
    };
    app = await startTestApp(require('../dashboard/routes/admin/applications'),
      { db, discordApi, broadcast: jest.fn(), setFlash: jest.fn(), Types: require('../utils/applyConfig').Types }, { guildId: 'guildA' });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });

  const publish = () => fetch(`${app.baseUrl}/admin/applications/publish`, { method: 'POST', redirect: 'manual' });

  test('طلبان متزامنان → إرسال واحد فقط (قبل الإصلاح: اثنان)', async () => {
    await Promise.all([publish(), publish()]);
    expect(sends).toBe(1);
    expect(db.getUnpublishedAcceptedApplications('guildA')).toHaveLength(0);
  });

  test('فشل الإرسال يُرجع المطالبة فيقدر الأدمن يعيد النشر', async () => {
    failSend = true;
    await publish();
    expect(db.getUnpublishedAcceptedApplications('guildA')).toHaveLength(2); // ما عُلّم منشور
    failSend = false; sends = 0;
    await publish();
    expect(sends).toBe(1);
    expect(db.getUnpublishedAcceptedApplications('guildA')).toHaveLength(0);
  });
});
