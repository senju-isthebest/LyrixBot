const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const NOW = new Date(2026, 9, 7, 12, 0, 0);
const CH = '123456789012345678';

describe('الملخص الأسبوعي', () => {
  let db, tmpPath, cfg, digest;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    cfg = require('../utils/configResolver'); digest = require('../utils/weeklyDigest');
  });
  afterEach(() => cleanupTestDb(tmpPath));

  const audit = (guild, type, target, at) => db.db.prepare('INSERT INTO server_audit_log (guild_id, event_type, target_id, created_at) VALUES (?, ?, ?, ?)').run(guild, type, target, at);
  const ticket = (guild, created, status = 'open', closed = null) => db.db.prepare('INSERT INTO tickets (guild_id, channel_id, user_id, status, created_at, closed_at) VALUES (?, ?, ?, ?, ?, ?)').run(guild, `c${Math.random()}`, 'u', status, created, closed);
  const activity = (guild, date, m, v) => db.db.prepare('INSERT INTO daily_activity (guild_id, date, message_count, voice_minutes) VALUES (?, ?, ?, ?)').run(guild, date, m, v);

  function seed() {
    audit('guildA', 'member_join', 'm1', '2026-09-29 10:00:00');
    audit('guildA', 'member_join', 'm2', '2026-09-30 10:00:00');
    audit('guildA', 'member_join', 'm3', '2026-10-01 10:00:00');
    audit('guildA', 'member_leave', 'm2', '2026-10-02 10:00:00'); // غادر مبكراً
    audit('guildA', 'member_leave', 'old', '2026-10-03 10:00:00'); // قديم غادر (ليس منضمّاً بالأسبوع)
    audit('guildA', 'member_leave', 'm3', '2026-09-30 09:00:00'); // غادر قبل انضمامه (لا يُحسب مبكراً)
    audit('guildA', 'member_join', 'p1', '2026-09-22 10:00:00'); // الأسبوع السابق
    audit('guildB', 'member_join', 'x1', '2026-09-29 10:00:00'); // سيرفر آخر
    activity('guildA', '2026-09-29', 100, 10); activity('guildA', '2026-10-04', 50, 5); activity('guildA', '2026-10-05', 999, 999); activity('guildB', '2026-09-29', 7, 7);
    ticket('guildA', '2026-09-30 10:00:00', 'closed', '2026-10-01 10:00:00'); ticket('guildB', '2026-09-30 10:00:00');
    db.db.prepare("INSERT INTO mod_cases (case_number, guild_id, action_type, user_id, moderator_id, created_at) VALUES (1,'guildA','warn','u','m','2026-10-02 10:00:00')").run();
  }

  test('النوافذ: الأسبوع ينتهي بالاثنين الحالي، ومفتاح الأسبوع هو الاثنين', () => {
    const w = digest.digestWindows(NOW);
    expect(w.weekKey).toBe('2026-10-05');
    expect(w.current).toEqual({ from: '2026-09-28 00:00:00', to: '2026-10-05 00:00:00' });
    expect(w.previous.from).toBe('2026-09-21 00:00:00');
    expect(digest.digestWindows(new Date(2026, 9, 11, 23, 59, 0)).weekKey).toBe('2026-10-05'); // الأحد
    expect(digest.digestWindows(new Date(2026, 9, 12, 0, 0, 1)).weekKey).toBe('2026-10-12'); // الاثنين التالي
  });

  test('الإحصاءات صحيحة ومقيّدة بالسيرفر، والاحتفاظ يتجاهل من غادر قبل الانضمام', () => {
    seed();
    const d = digest.buildDigest('guildA', NOW);
    expect(d.cur).toMatchObject({ joins: 3, leaves: 3, joinedMembers: 3, earlyLeavers: 1, messages: 150, voiceMinutes: 15, ticketsOpened: 1, ticketsClosed: 1, modCases: 1 });
    expect(d.prev.joins).toBe(1);
    expect(d.net).toBe(0);
    expect(d.retention).toBe(67);
    const b = digest.buildDigest('guildB', NOW);
    expect(b.cur).toMatchObject({ joins: 1, messages: 7, ticketsOpened: 1, modCases: 0 });
  });

  test('بلا منضمّين: الاحتفاظ null (لا قسمة على صفر)', () => {
    expect(digest.buildDigest('guildA', NOW).retention).toBeNull();
    expect(digest.retentionPct({ joinedMembers: 0, earlyLeavers: 0 })).toBeNull();
  });

  function world({ channel = true, failSend = false, guildId = 'guildA' } = {}) {
    const sent = [];
    const ch = { id: CH, isTextBased: () => true, send: jest.fn(async (m) => { if (failSend) throw new Error('Missing Access'); sent.push(m); }) };
    const guild = { id: guildId, channels: { cache: new Map(channel ? [[CH, ch]] : []), fetch: async () => null } };
    return { sent, ch, client: { guilds: { cache: new Map([[guildId, guild]]) } } };
  }
  const notes = (g) => db.getNotifications('nobody', g, 20);

  test('معطّل افتراضياً: لا إرسال ولا حجز ولا إشعار', async () => {
    const w = world();
    await digest.runWeeklyDigest(w.client, NOW);
    expect(w.sent).toHaveLength(0);
    expect(db.db.prepare('SELECT COUNT(*) c FROM weekly_digest_log').get().c).toBe(0);
  });

  test('مفعّل مع قناة: رسالة واحدة بدون منشن + إشعار للوحة، وتكرار التشغيل لا يرسل ثانية', async () => {
    seed();
    cfg.setConfig('guildA', 'WEEKLY_DIGEST_ENABLED', true);
    cfg.setConfig('guildA', 'WEEKLY_DIGEST_CHANNEL_ID', CH);
    const w = world();
    await digest.runWeeklyDigest(w.client, NOW);
    await digest.runWeeklyDigest(w.client, NOW);
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0].allowedMentions).toEqual({ parse: [] });
    expect(JSON.stringify(w.sent[0].embeds[0].toJSON())).toMatch(/انضمّ 3/);
    expect(notes('guildA')).toHaveLength(1);
  });

  test('الأسبوع التالي يرسل من جديد', async () => {
    cfg.setConfig('guildA', 'WEEKLY_DIGEST_ENABLED', true);
    cfg.setConfig('guildA', 'WEEKLY_DIGEST_CHANNEL_ID', CH);
    const w = world();
    await digest.runWeeklyDigest(w.client, NOW);
    await digest.runWeeklyDigest(w.client, new Date(2026, 9, 14, 9, 0, 0));
    expect(w.sent).toHaveLength(2);
  });

  test('بلا قناة: إشعار اللوحة فقط', async () => {
    cfg.setConfig('guildA', 'WEEKLY_DIGEST_ENABLED', true);
    const w = world();
    await digest.runWeeklyDigest(w.client, NOW);
    expect(w.ch.send).not.toHaveBeenCalled();
    expect(notes('guildA')).toHaveLength(1);
  });

  test('فشل الإرسال يحرّر الحجز وتنجح المحاولة التالية (لا إشعار قبل النجاح)', async () => {
    cfg.setConfig('guildA', 'WEEKLY_DIGEST_ENABLED', true);
    cfg.setConfig('guildA', 'WEEKLY_DIGEST_CHANNEL_ID', CH);
    await digest.runWeeklyDigest(world({ failSend: true }).client, NOW);
    expect(db.db.prepare('SELECT COUNT(*) c FROM weekly_digest_log').get().c).toBe(0);
    expect(notes('guildA')).toHaveLength(0);
    const ok = world();
    await digest.runWeeklyDigest(ok.client, NOW);
    expect(ok.sent).toHaveLength(1);
  });

  test('قناة ليست بهذا السيرفر (غير موجودة بقنواته): لا إرسال والحجز يُحرَّر', async () => {
    cfg.setConfig('guildA', 'WEEKLY_DIGEST_ENABLED', true);
    cfg.setConfig('guildA', 'WEEKLY_DIGEST_CHANNEL_ID', CH);
    const w = world({ channel: false });
    await digest.runWeeklyDigest(w.client, NOW);
    expect(w.ch.send).not.toHaveBeenCalled();
    expect(db.db.prepare('SELECT COUNT(*) c FROM weekly_digest_log').get().c).toBe(0);
  });

  test('عزل الإعدادات: تفعيل سيرفر A لا يرسل لسيرفر B', async () => {
    cfg.setConfig('guildA', 'WEEKLY_DIGEST_ENABLED', true);
    const w = world({ guildId: 'guildB' });
    await digest.runWeeklyDigest(w.client, NOW);
    expect(notes('guildB')).toHaveLength(0);
  });

  test('الحجز ذري', () => {
    expect(db.claimWeeklyDigest('guildA', '2026-10-05')).toBe(true);
    expect(db.claimWeeklyDigest('guildA', '2026-10-05')).toBe(false);
    expect(db.claimWeeklyDigest('guildB', '2026-10-05')).toBe(true);
  });

  test('ready.js يسجّل الوظيفة WeeklyDigest', () => {
    expect(require('fs').readFileSync(require('path').join(__dirname, '../events/ready.js'), 'utf8')).toMatch(/runJob\('WeeklyDigest'/);
  });
});
