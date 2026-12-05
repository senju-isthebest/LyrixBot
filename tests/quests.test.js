const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { startTestApp } = require('./helpers/testApp');

const msg = (guildId, userId, content = 'hello world', extra = {}) => ({ guild: { id: guildId }, author: { id: userId, bot: false }, content, ...extra });

describe('quests', () => {
  let db, tmpPath, Q, app;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    Q = require('../utils/questEngine');
    app = await startTestApp(require('../dashboard/routes/admin/quests'), { db, setFlash: jest.fn() }, { guildId: 'gA', views: true });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });
  const mkQuest = (g, o = {}) => db.createQuest(g, { title: 'Chat', target: 3, rewardPoints: 20, ...o }, 'adm');
  const send = (g, u, n, t0 = 1_000_000) => { let done = []; for (let i = 0; i < n; i++) done = done.concat(Q.recordMessage(msg(g, u), t0 + i * (Q.MIN_GAP_MS + 1))); return done; };

  describe('المحرك', () => {
    test('يكتمل عند بلوغ الهدف ويمنح المكافأة مرة واحدة فقط', () => {
      mkQuest('gA');
      const done = send('gA', 'u1', 6);
      expect(done).toHaveLength(1);
      expect(db.getUser('u1', 'gA').points).toBe(20);
      expect(db.getQuestProgressToday('gA', 'u1')[0]).toMatchObject({ progress: 3 }); // لا يتقدّم بعد الإكمال
    });
    test('سباق: عدة استدعاءات تسجيل متزامنة لا تضاعف المكافأة', () => {
      mkQuest('gA', { target: 1 });
      const results = Array.from({ length: 20 }, () => db.recordQuestProgress('gA', 'u1', 'messages', 1));
      expect(results.flat()).toHaveLength(1);
      expect(db.getUser('u1', 'gA').points).toBe(20);
    });
    test('بوت/ويب هوك/رسالة قصيرة/بسرعة كبيرة لا تُحتسب', () => {
      mkQuest('gA', { target: 1 });
      expect(Q.recordMessage({ ...msg('gA', 'b'), author: { id: 'b', bot: true } })).toEqual([]);
      expect(Q.recordMessage(msg('gA', 'w', 'hello there', { webhookId: '1' }))).toEqual([]);
      expect(Q.recordMessage(msg('gA', 's', 'hey'))).toEqual([]);
      expect(db.getQuestProgressToday('gA', 'b')[0].progress).toBe(0);
    });
    test('حد أدنى بين رسالتين: رسالتان خلال ثانية تُحتسب واحدة', () => {
      mkQuest('gA', { target: 99 });
      Q.recordMessage(msg('gA', 'u1'), 5_000_000); Q.recordMessage(msg('gA', 'u1'), 5_000_500);
      expect(db.getQuestProgressToday('gA', 'u1')[0].progress).toBe(1);
    });
    test('عزل السيرفرات: مهام gA لا تتأثر برسائل gB ولا تمنح نقاطاً هناك', () => {
      mkQuest('gA', { target: 1 });
      expect(send('gB', 'u1', 3)).toEqual([]);
      expect(db.getUser('u1', 'gB').points).toBe(0);
      expect(db.getQuestProgressToday('gB', 'u1')).toEqual([]);
    });
    test('مهمة متوقفة لا تتقدّم؛ الحذف يمسح تقدمها هي فقط', () => {
      const a = mkQuest('gA', { target: 5 }), b = mkQuest('gA', { title: 'B', target: 5 });
      send('gA', 'u1', 2);
      db.setQuestActive(a, 'gA', false); Q.invalidate('gA');
      send('gA', 'u1', 2, 9_000_000);
      expect(db.getQuestProgressToday('gA', 'u1').map(r => [r.id, r.progress])).toEqual([[b, 4]]);
      expect(db.removeQuest(a, 'gA')).toBe(true);
      expect(db.db.prepare('SELECT COUNT(*) n FROM quest_progress WHERE quest_id=?').get(a).n).toBe(0);
      expect(db.db.prepare('SELECT COUNT(*) n FROM quest_progress WHERE quest_id=?').get(b).n).toBe(1);
    });
    test('إيقاف/حذف مهمة سيرفر آخر لا يعمل', () => {
      const a = mkQuest('gA');
      expect(db.setQuestActive(a, 'gB', false)).toBe(false);
      expect(db.removeQuest(a, 'gB')).toBe(false);
      expect(db.getQuests('gA')).toHaveLength(1);
    });
    test('لا يرمي أبداً على مدخلات تالفة', () => {
      expect(() => { Q.recordMessage(null); Q.recordMessage({}); Q.recordMessage({ guild: { id: 'g' }, author: { id: 'u' }, content: 5 }); }).not.toThrow();
    });
  });

  describe('مهام الفويس', () => {
    test('دقائق الفويس تُكمل مهمة voice_minutes فقط ولا تلمس مهام الرسائل', () => {
      const v = mkQuest('gA', { title: 'Voice', metric: 'voice_minutes', target: 3, rewardPoints: 9 });
      const m = mkQuest('gA', { title: 'Msg', target: 3 });
      let done = [];
      for (let i = 0; i < 3; i++) done = done.concat(Q.recordVoiceMinutes('gA', 'u1', 1, 2_000_000 + i));
      expect(done.map(d => d.id)).toEqual([v]);
      expect(db.getUser('u1', 'gA').points).toBe(9);
      expect(db.getQuestProgressToday('gA', 'u1').find(r => r.id === m).progress).toBe(0);
    });
    test('عزل السيرفر + بلا مهمة فويس لا شيء يُكتب + مدخلات تالفة لا ترمي', () => {
      mkQuest('gA', { metric: 'voice_minutes', target: 1 });
      expect(Q.recordVoiceMinutes('gB', 'u1', 5, 3_000_000)).toEqual([]);
      expect(() => { Q.recordVoiceMinutes(null, 'u'); Q.recordVoiceMinutes('g', 'u', -3); Q.recordVoiceMinutes('g', 'u', NaN); }).not.toThrow();
      expect(db.db.prepare('SELECT COUNT(*) n FROM quest_progress').get().n).toBe(0);
    });
    test('لوحة التحكم تقبل metric صالح وترفض غيره', async () => {
      const post = (b) => fetch(`${app.baseUrl}/admin/quests/add`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(b) });
      await post({ title: 'V', target: '30', metric: 'voice_minutes' });
      await post({ title: 'X', target: '30', metric: 'drop table' });
      expect(db.getQuests('gA').map(q => q.metric)).toEqual(['voice_minutes']);
    });
  });

  describe('لوحة التحكم (HTTP)', () => {
    const post = (p, body) => fetch(`${app.baseUrl}${p}`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
    test('إضافة صالحة تُحفظ للسيرفر النشط فقط', async () => {
      await post('/admin/quests/add', { title: 'Chat', target: '10', reward: '15' });
      expect(db.getQuests('gA')).toHaveLength(1); expect(db.getQuests('gB')).toHaveLength(0);
    });
    test.each([[{ title: '', target: '5' }], [{ title: 'x', target: '0' }], [{ title: 'x', target: '10001' }], [{ title: 'x', target: '5', reward: '-1' }], [{ title: 'x', target: '5', reward: '1001' }], [{ title: 'x', target: '1.5' }], [{ title: 'x'.repeat(61), target: '5' }]])('قيم غير صالحة تُرفض: %j', async (body) => {
      await post('/admin/quests/add', body);
      expect(db.getQuests('gA')).toHaveLength(0);
    });
    test('حد 10 مهام لكل سيرفر', async () => {
      for (let i = 0; i < 10; i++) mkQuest('gA');
      await post('/admin/quests/add', { title: 'x', target: '5' });
      expect(db.getQuests('gA')).toHaveLength(10);
    });
    test('XSS: العنوان يُهرَّب بالصفحة', async () => {
      mkQuest('gA', { title: '<script>alert(1)</script>' });
      const html = await (await fetch(`${app.baseUrl}/admin/quests`)).text();
      expect(html).not.toContain('<script>alert(1)</script>'); expect(html).toContain('&lt;script&gt;');
    });
    test('toggle/remove عبر HTTP تعمل لسيرفر الجلسة فقط', async () => {
      const a = mkQuest('gA'), b = mkQuest('gB');
      await post(`/admin/quests/${a}/toggle`, {});
      expect(db.getQuests('gA')[0].active).toBe(0);
      await post(`/admin/quests/${b}/remove`, {});
      expect(db.getQuests('gB')).toHaveLength(1);
      await post(`/admin/quests/${a}/remove`, {});
      expect(db.getQuests('gA')).toHaveLength(0);
    });
  });
});
