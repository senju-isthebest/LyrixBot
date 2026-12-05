const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('utils/database — استعلامات التحليلات الجديدة', () => {
  let db, tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  describe('getTicketVolumeByDepartment', () => {
    test('يجمّع التذاكر حسب القسم، ويعطي "بلا قسم" للتذاكر بدون department_id', () => {
      const deptId = db.db.prepare(`INSERT INTO ticket_departments (guild_id, name) VALUES (?, ?)`).run('guildA', 'الدعم الفني').lastInsertRowid;
      const t1 = db.createTicket('guildA', 'chan1', 'user1', null);
      const t2 = db.createTicket('guildA', 'chan2', 'user2', null);
      db.setTicketDepartment(t1, deptId);
      db.createTicket('guildA', 'chan3', 'user3', null); // بلا قسم

      const result = db.getTicketVolumeByDepartment('guildA');
      const supportDept = result.find((r) => r.label === 'الدعم الفني');
      const noneDept = result.find((r) => r.label === 'بلا قسم');
      expect(supportDept.value).toBe(1);
      expect(noneDept.value).toBe(2);
    });

    test('سيرفر آخر لا يظهر بنتائج هذا السيرفر', () => {
      db.createTicket('guildA', 'chan1', 'user1', null);
      db.createTicket('guildB', 'chan2', 'user2', null);
      const totalA = db.getTicketVolumeByDepartment('guildA').reduce((s, r) => s + r.value, 0);
      expect(totalA).toBe(1);
    });
  });

  describe('getModActionsByType', () => {
    test('يجمّع حسب النوع (warn/timeout/ban...) خلال النطاق الزمني', () => {
      db.createModCase('guildA', 'warn', 'user1', 'mod1', 'سبب');
      db.createModCase('guildA', 'warn', 'user2', 'mod1', 'سبب');
      db.createModCase('guildA', 'ban', 'user3', 'mod1', 'سبب');

      const result = db.getModActionsByType('guildA', 30);
      const warnRow = result.find((r) => r.label === 'warn');
      const banRow = result.find((r) => r.label === 'ban');
      expect(warnRow.value).toBe(2);
      expect(banRow.value).toBe(1);
    });

    test('يستثني إجراءات أقدم من النطاق المطلوب', () => {
      db.db.prepare(`
        INSERT INTO mod_cases (case_number, guild_id, action_type, user_id, moderator_id, reason, created_at)
        VALUES (1, ?, 'warn', 'user1', 'mod1', 'قديم', datetime('now', '-100 days'))
      `).run('guildA');
      db.createModCase('guildA', 'warn', 'user2', 'mod1', 'حديث');

      const result = db.getModActionsByType('guildA', 30);
      const warnRow = result.find((r) => r.label === 'warn');
      expect(warnRow.value).toBe(1); // فقط الحديث
    });
  });

  describe('getPointsDistribution', () => {
    test('يوزّع الأعضاء على فئات النقاط الصحيحة', () => {
      db.addPoints('user1', 'guildA', 0, 'test');
      db.addPoints('user2', 'guildA', 50, 'test');
      db.addPoints('user3', 'guildA', 750, 'test');
      db.addPoints('user4', 'guildA', 10000, 'test');

      const dist = db.getPointsDistribution('guildA');
      expect(dist.find((d) => d.label === '0').value).toBe(1);
      expect(dist.find((d) => d.label === '1-99').value).toBe(1);
      expect(dist.find((d) => d.label === '500-999').value).toBe(1);
      expect(dist.find((d) => d.label === '5000+').value).toBe(1);
    });

    test('مجموع كل الفئات يساوي عدد الأعضاء الكلي (بلا ازدواج أو نقص)', () => {
      for (let i = 0; i < 10; i++) db.addPoints(`user${i}`, 'guildA', i * 111, 'test');
      const dist = db.getPointsDistribution('guildA');
      const total = dist.reduce((s, d) => s + d.value, 0);
      expect(total).toBe(10);
    });
  });
});
