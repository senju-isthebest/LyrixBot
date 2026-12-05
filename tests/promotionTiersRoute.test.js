const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { createFakeRouter, invoke } = require('./helpers/fakeRouter');

describe('routes/admin/promotion-tiers', () => {
  let db, tmpPath, router, flashes;

  function setup() {
    ({ db, tmpPath } = freshTestDb());
    router = createFakeRouter();
    flashes = [];
    require('../dashboard/routes/admin/promotion-tiers')(router, {
      db, setFlash: (req, type, msg) => flashes.push([type, msg]),
      discordApi: { getGuildRoles: async () => [] },
    });
  }
  afterEach(() => cleanupTestDb(tmpPath));

  test('إضافة رتبة جديدة: تُحفَظ بآخر القائمة', async () => {
    setup();
    await invoke(router, 'POST /admin/promotion-tiers/create', {
      guildId: 'gA', body: { name: 'Junior', role_id: 'r1', points_required: '10' },
    });
    expect(db.getPromotionTiers('gA')).toEqual([{ name: 'Junior', role_id: 'r1', points_required: 10 }]);
    expect(flashes[0][0]).toBe('success');
  });

  test('points_required فاضي = null (أعلى رتبة) — لا يُرفض كخطأ', async () => {
    setup();
    await invoke(router, 'POST /admin/promotion-tiers/create', {
      guildId: 'gA', body: { name: 'Top', role_id: 'r1', points_required: '' },
    });
    expect(db.getPromotionTiers('gA')[0].points_required).toBeNull();
  });

  test('اسم أو رتبة فاضية يُرفض، ما يُحفَظ', async () => {
    setup();
    await invoke(router, 'POST /admin/promotion-tiers/create', {
      guildId: 'gA', body: { name: '', role_id: 'r1', points_required: '10' },
    });
    expect(db.getPromotionTiers('gA')).toHaveLength(0);
    expect(flashes[0][0]).toBe('error');
  });

  test('نقاط سالبة أو غير رقمية تُرفض', async () => {
    setup();
    await invoke(router, 'POST /admin/promotion-tiers/create', {
      guildId: 'gA', body: { name: 'X', role_id: 'r1', points_required: '-5' },
    });
    expect(db.getPromotionTiers('gA')).toHaveLength(0);

    await invoke(router, 'POST /admin/promotion-tiers/create', {
      guildId: 'gA', body: { name: 'X', role_id: 'r1', points_required: 'abc' },
    });
    expect(db.getPromotionTiers('gA')).toHaveLength(0);
  });

  test('عزل السيرفرات: القراءة نفسها لازم تكون بسيرفر الطالب فقط، لا سيرفر آخر بالصدفة', async () => {
    setup();
    db.setPromotionTiers('gA', [
      { name: 'A1', role_id: 'a1', points_required: 10 },
      { name: 'A2', role_id: 'a2', points_required: 20 },
    ]);
    db.setPromotionTiers('gB', [{ name: 'B1', role_id: 'b1', points_required: 5 }]);

    await invoke(router, 'POST /admin/promotion-tiers/:index/update', {
      guildId: 'gB', params: { index: '0' }, body: { name: 'Renamed', role_id: 'b1', points_required: '99' },
    });

    expect(db.getPromotionTiers('gA')).toHaveLength(2); // A لم يتأثر إطلاقاً
    expect(db.getPromotionTiers('gA')[0].name).toBe('A1');
    expect(db.getPromotionTiers('gB')).toHaveLength(1); // B يبقى بعنصر واحد، لا يتضخم لعنصرين من A
    expect(db.getPromotionTiers('gB')[0].name).toBe('Renamed');
  });

  test('تعديل رتبة موجودة: يحفظ القيم الجديدة بنفس الموضع', async () => {
    setup();
    db.setPromotionTiers('gA', [
      { name: 'Junior', role_id: 'r1', points_required: 10 },
      { name: 'Senior', role_id: 'r2', points_required: 50 },
    ]);
    await invoke(router, 'POST /admin/promotion-tiers/:index/update', {
      guildId: 'gA', params: { index: '0' }, body: { name: 'Newbie', role_id: 'r1', points_required: '15' },
    });
    const tiers = db.getPromotionTiers('gA');
    expect(tiers[0]).toEqual({ name: 'Newbie', role_id: 'r1', points_required: 15 });
    expect(tiers[1].name).toBe('Senior'); // الثانية لم تتأثر
  });

  test('index غير موجود (خارج الحدود) → خطأ، لا يرمي استثناء', async () => {
    setup();
    db.setPromotionTiers('gA', [{ name: 'Only', role_id: 'r1', points_required: 10 }]);
    await invoke(router, 'POST /admin/promotion-tiers/:index/update', {
      guildId: 'gA', params: { index: '5' }, body: { name: 'X', role_id: 'r1', points_required: '10' },
    });
    expect(flashes[0][0]).toBe('error');
    expect(db.getPromotionTiers('gA')).toHaveLength(1); // بلا تغيير
  });

  test('حذف رتبة: تُزال والباقي يحافظ على ترتيبه', async () => {
    setup();
    db.setPromotionTiers('gA', [
      { name: 'A', role_id: 'r1', points_required: 10 },
      { name: 'B', role_id: 'r2', points_required: 20 },
      { name: 'C', role_id: 'r3', points_required: 30 },
    ]);
    await invoke(router, 'POST /admin/promotion-tiers/:index/delete', { guildId: 'gA', params: { index: '1' } });
    const tiers = db.getPromotionTiers('gA');
    expect(tiers.map(t => t.name)).toEqual(['A', 'C']);
  });

  test('تحريك للأعلى/للأسفل: يبدّل الموضع مع الجار مباشرة', async () => {
    setup();
    db.setPromotionTiers('gA', [
      { name: 'A', role_id: 'r1', points_required: 10 },
      { name: 'B', role_id: 'r2', points_required: 20 },
    ]);
    await invoke(router, 'POST /admin/promotion-tiers/:index/move', { guildId: 'gA', params: { index: '1' }, body: { direction: 'up' } });
    expect(db.getPromotionTiers('gA').map(t => t.name)).toEqual(['B', 'A']);
  });

  test('تحريك أول عنصر للأعلى أو آخر عنصر للأسفل: بلا تأثير، بلا استثناء', async () => {
    setup();
    db.setPromotionTiers('gA', [
      { name: 'A', role_id: 'r1', points_required: 10 },
      { name: 'B', role_id: 'r2', points_required: 20 },
    ]);
    await invoke(router, 'POST /admin/promotion-tiers/:index/move', { guildId: 'gA', params: { index: '0' }, body: { direction: 'up' } });
    expect(db.getPromotionTiers('gA').map(t => t.name)).toEqual(['A', 'B']); // بلا تغيير

    await invoke(router, 'POST /admin/promotion-tiers/:index/move', { guildId: 'gA', params: { index: '1' }, body: { direction: 'down' } });
    expect(db.getPromotionTiers('gA').map(t => t.name)).toEqual(['A', 'B']); // بلا تغيير
  });

  test('عرض القائمة (GET): يرجّع الصفوف بترتيبها الصحيح مع roleName من discordApi', async () => {
    ({ db, tmpPath } = freshTestDb());
    router = createFakeRouter();
    require('../dashboard/routes/admin/promotion-tiers')(router, {
      db, setFlash: () => {},
      discordApi: { getGuildRoles: async () => [{ id: 'r1', name: 'Junior Role', position: 1 }, { id: '@everyone', name: '@everyone', position: 0 }] },
    });
    db.setPromotionTiers('gA', [{ name: 'Junior', role_id: 'r1', points_required: 10 }]);
    const { res } = await invoke(router, 'GET /admin/promotion-tiers', { guildId: 'gA' });
    expect(res.rendered.data.rows[0].roleName).toBe('Junior Role');
    expect(res.rendered.data.roles).toHaveLength(1); // @everyone استُبعد
  });
});
