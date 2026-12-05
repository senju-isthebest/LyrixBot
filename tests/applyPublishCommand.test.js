const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('/apply-publish — مطالبة ذرية قبل الإرسال', () => {
  let db, tmpPath, command;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    jest.doMock('../utils/checkAdminUser', () => ({ requireApplicationReviewer: async () => true }));
    command = require('../commands/apply/apply-publish');
    for (const u of ['u1', 'u2']) {
      const id = db.createApplication(u, 'guildA', 'staff', {});
      db.db.prepare("UPDATE applications SET status='accepted', reviewed_at=datetime('now') WHERE id=?").run(id);
    }
  });
  afterEach(() => { jest.dontMock('../utils/checkAdminUser'); cleanupTestDb(tmpPath); });

  function makeInteraction({ channelExists = true, failSend = false } = {}) {
    const state = { sends: 0, replies: [] };
    const { getResultsChannelId } = require('../utils/applyConfig');
    const chanId = String(getResultsChannelId('guildA'));
    const channel = {
      toString: () => '#results',
      send: async () => { state.sends++; await new Promise(r => setTimeout(r, 40)); if (failSend) throw new Error('Missing Access'); },
    };
    const interaction = {
      guildId: 'guildA',
      deferReply: async () => {},
      editReply: async (m) => { state.replies.push(m.content); },
      guild: { channels: { cache: { get: (id) => (channelExists && id === chanId ? channel : undefined) } }, iconURL: () => null },
    };
    return { interaction, state };
  }

  test('تنفيذان متزامنان → إرسال واحد فقط، والثاني يُبلَّغ أن لا جديد', async () => {
    const a = makeInteraction(); const b = makeInteraction();
    a.state = b.state = a.state; // عدّاد مشترك
    // نجمع الإرسالات بعدّاد واحد
    let sends = 0;
    for (const x of [a, b]) {
      const orig = x.interaction.guild.channels.cache.get;
      x.interaction.guild.channels.cache.get = (id) => { const c = orig(id); return c && { ...c, send: async () => { sends++; await new Promise(r => setTimeout(r, 40)); } }; };
    }
    await Promise.all([command.execute(a.interaction), command.execute(b.interaction)]);
    expect(sends).toBe(1);
    expect(db.getUnpublishedAcceptedApplications('guildA')).toHaveLength(0);
  });

  test('فشل الإرسال: المطالبة تُرجَع (لا يُعلَّم أحد منشوراً) ويُبلَّغ المستخدم بدل استثناء', async () => {
    const t = makeInteraction({ failSend: true });
    await expect(command.execute(t.interaction)).resolves.not.toThrow();
    expect(db.getUnpublishedAcceptedApplications('guildA')).toHaveLength(2);
    expect(t.state.replies.at(-1)).toMatch(/فشل إرسال الإعلان/);
    // إعادة المحاولة بعد الإصلاح تنجح
    const ok = makeInteraction();
    await command.execute(ok.interaction);
    expect(ok.state.sends).toBe(1);
    expect(db.getUnpublishedAcceptedApplications('guildA')).toHaveLength(0);
  });

  test('قناة الإعلانات غير موجودة: لا مطالبة ولا تغيير حالة', async () => {
    const t = makeInteraction({ channelExists: false });
    await command.execute(t.interaction);
    expect(t.state.sends).toBe(0);
    expect(db.getUnpublishedAcceptedApplications('guildA')).toHaveLength(2);
  });

  test('نجاح عادي: إرسال واحد وتعليم الكل', async () => {
    const t = makeInteraction();
    await command.execute(t.interaction);
    expect(t.state.sends).toBe(1);
    expect(db.getUnpublishedAcceptedApplications('guildA')).toHaveLength(0);
    expect(t.state.replies.at(-1)).toMatch(/تم نشر إعلان/);
  });
});
