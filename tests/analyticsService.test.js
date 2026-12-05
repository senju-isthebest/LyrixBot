const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d, h = 12) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(h)}:00:00`;
const daysAgo = (n, now) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate()); d.setDate(d.getDate() - n); return d; };

describe('analyticsService', () => {
  let db, tmpPath, A;
  const NOW = new Date(2026, 9, 8, 15, 0, 0); // 2026-10-08 محلي
  const ev = (guild, type, user, when) => db.db.prepare('INSERT INTO server_audit_log (guild_id, event_type, target_id, created_at) VALUES (?,?,?,?)').run(guild, type, user, when);
  let caseNo = 0;
  const kase = (guild, mod, when) => db.db.prepare("INSERT INTO mod_cases (case_number, guild_id, action_type, user_id, moderator_id, created_at) VALUES (?,?,?,?,?,?)").run(++caseNo, guild, 'warn', 'u', mod, when);
  const act = (guild, date, m, v) => db.db.prepare('INSERT INTO daily_activity (guild_id, date, message_count, voice_minutes) VALUES (?,?,?,?)').run(guild, date, m, v);

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); A = require('../utils/analyticsService'); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('normalizeRange: فقط 7/30/90 وإلا 30', () => {
    expect([A.normalizeRange('7'), A.normalizeRange('90'), A.normalizeRange('1'), A.normalizeRange(undefined), A.normalizeRange('abc')]).toEqual([7, 90, 30, 30, 30]);
  });

  test('buildWindows: نافذتان متجاورتان بنفس الطول وقائمة أيام صحيحة تنتهي باليوم الحالي', () => {
    const w = A.buildWindows(7, NOW);
    expect(w.dayList).toHaveLength(7);
    expect(w.dayList[6]).toBe('2026-10-08');
    expect(w.dayList[0]).toBe('2026-10-02');
    expect(w.current.from).toBe('2026-10-02 00:00:00');
    expect(w.current.to).toBe('2026-10-09 00:00:00');
    expect(w.previous.to).toBe(w.current.from);
    expect(w.previous.from).toBe('2026-09-25 00:00:00');
  });

  test('pctChange: أساس صفري → null (لا قسمة على صفر) أو 0', () => {
    expect(A.pctChange(10, 5)).toBe(100);
    expect(A.pctChange(5, 10)).toBe(-50);
    expect(A.pctChange(3, 0)).toBeNull();
    expect(A.pctChange(0, 0)).toBe(0);
  });

  test('نمو يومي صحيح + الحالية مقابل السابقة', () => {
    ev('gA', 'member_join', 'u1', stamp(daysAgo(0, NOW)));
    ev('gA', 'member_join', 'u2', stamp(daysAgo(0, NOW), 23));
    ev('gA', 'member_leave', 'u3', stamp(daysAgo(1, NOW)));
    ev('gA', 'member_join', 'u4', stamp(daysAgo(10, NOW))); // الفترة السابقة (7 أيام) فقط
    const d = A.getAnalytics('gA', 7, NOW);
    expect(d.joinsByDay).toEqual([0, 0, 0, 0, 0, 0, 2]);
    expect(d.leavesByDay).toEqual([0, 0, 0, 0, 0, 1, 0]);
    expect(d.cumulativeNet).toEqual([0, 0, 0, 0, 0, -1, 1]);
    const joins = d.comparison.find(m => m.key === 'joins');
    expect(joins).toMatchObject({ current: 2, previous: 1, change: 100 });
    expect(d.comparison.find(m => m.key === 'net')).toMatchObject({ current: 1, previous: 1 });
  });

  test('لا اقتطاع عند 2000 حدث (كان الحد القديم يُسقط الأحدث/الأقدم)', () => {
    const tx = db.db.transaction(() => { for (let i = 0; i < 2600; i++) ev('gA', 'member_join', `u${i}`, stamp(daysAgo(i % 7, NOW), 10)); });
    tx();
    const d = A.getAnalytics('gA', 7, NOW);
    expect(d.joinsByDay.reduce((a, b) => a + b, 0)).toBe(2600);
  });

  test('عزل: أحداث سيرفر آخر لا تدخل أي رقم', () => {
    ev('gB', 'member_join', 'x', stamp(daysAgo(0, NOW))); kase('gB', 'm9', stamp(daysAgo(0, NOW))); act('gB', '2026-10-08', 999, 999);
    const d = A.getAnalytics('gA', 7, NOW);
    expect(d.joinsByDay.every(n => n === 0)).toBe(true);
    expect(d.casesByDay.every(n => n === 0)).toBe(true);
    expect(d.messagesByDay.every(n => n === 0)).toBe(true);
    expect(d.staff).toEqual([]);
  });

  test('تفاعل: متوسط الرسائل وأيام النشاط وقضايا الإشراف وأداء الستاف', () => {
    act('gA', '2026-10-08', 70, 10); act('gA', '2026-10-07', 0, 5); act('gA', '2026-10-06', 30, 0);
    kase('gA', 'm1', stamp(daysAgo(0, NOW))); kase('gA', 'm1', stamp(daysAgo(2, NOW))); kase('gA', 'm2', stamp(daysAgo(3, NOW)));
    const d = A.getAnalytics('gA', 7, NOW);
    expect(d.messagesByDay[6]).toBe(70);
    expect(d.engagement).toMatchObject({ avgMessagesPerDay: 14, activeDays: 2, activeDaysPct: 29 });
    expect(d.staff.map(s => [s.staffId, s.casesHandled])).toEqual([['m1', 2], ['m2', 1]]);
    expect(d.casesByDay.reduce((a, b) => a + b, 0)).toBe(3);
  });

  test('احتفاظ: منضمّ غادر بنفس الفترة لا يُحسب محتفَظاً به', () => {
    ev('gA', 'member_join', 'a', stamp(daysAgo(3, NOW), 9)); ev('gA', 'member_join', 'b', stamp(daysAgo(3, NOW), 9));
    ev('gA', 'member_leave', 'b', stamp(daysAgo(2, NOW), 9));
    expect(A.getAnalytics('gA', 7, NOW).retention.current).toBe(50);
    expect(A.getAnalytics('gA', 7, NOW).retention.previous).toBeNull();
  });
});

describe('تصدير CSV: growth و period-comparison', () => {
  let db, tmpPath, app;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    app = await startTestApp(require('../dashboard/routes/admin/cases-analytics'), { db }, { guildId: 'guildA' });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });

  test('growth.csv: ترويسة وصفوف بعدد أيام النطاق، وبيانات هذا السيرفر فقط', async () => {
    const now = new Date();
    db.db.prepare('INSERT INTO server_audit_log (guild_id, event_type, target_id, created_at) VALUES (?,?,?,?)').run('guildA', 'member_join', 'u1', stamp(now));
    db.db.prepare('INSERT INTO server_audit_log (guild_id, event_type, target_id, created_at) VALUES (?,?,?,?)').run('guildOther', 'member_join', 'u9', stamp(now));
    const res = await fetch(`${app.baseUrl}/admin/analytics/export/growth.csv?days=7`);
    expect(res.status).toBe(200);
    const lines = (await res.text()).replace('﻿', '').trim().split(/\r?\n/);
    expect(lines[0]).toBe('date,joins,leaves,net,mod_cases,messages,voice_minutes');
    expect(lines).toHaveLength(8);
    expect(lines[7].split(',')[1]).toBe('1');
  });

  test('period-comparison.csv: كل المؤشرات؛ النطاق غير الصالح يعود 30', async () => {
    const res = await fetch(`${app.baseUrl}/admin/analytics/export/period-comparison.csv?days=999`);
    const text = (await res.text()).replace('﻿', '');
    expect(text.split(/\r?\n/)[0]).toBe('metric,current,previous,change_pct');
    expect(text).toContain('joins,0,0,0');
    const g = await (await fetch(`${app.baseUrl}/admin/analytics/export/growth.csv?days=999`)).text();
    expect(g.trim().split(/\r?\n/)).toHaveLength(31);
  });
});
