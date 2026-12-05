const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const Database = require('better-sqlite3');

describe('redeemCode — ذرّي فعلاً الآن (كان فحص+زيادة+إدراج بلا معاملة واحدة)', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('استخدام عادي: ينجح، uses تزيد بواحد فقط', () => {
    const id = db.createRedeemCode('g1', 'ABC', 50, 3, null, 'admin1');
    expect(db.redeemCode(id, 'u1')).toEqual({ ok: true });
    expect(db.getRedeemCode('g1', 'ABC').uses).toBe(1);
  });

  test('نفس المستخدم يحاول ثانية → already_used برسالة واضحة، uses لا تزيد (بدل رمي استثناء)', () => {
    const id = db.createRedeemCode('g1', 'DEF', 50, 5, null, 'admin1');
    expect(db.redeemCode(id, 'u1')).toEqual({ ok: true });
    expect(() => db.redeemCode(id, 'u1')).not.toThrow(); // الباگ القديم: قيد PRIMARY KEY يرمي استثناء غير مُعالَج هنا
    expect(db.redeemCode(id, 'u1')).toEqual({ ok: false, reason: 'already_used' });
    expect(db.getRedeemCode('g1', 'DEF').uses).toBe(1); // لم تزد من المحاولة المرفوضة
  });

  test('نفدت الاستخدامات → exhausted، ولا صف استخدام "ناجح" يبقى معلّقاً لصاحب المحاولة الأخيرة', () => {
    const id = db.createRedeemCode('g1', 'GHI', 50, 2, null, 'admin1');
    expect(db.redeemCode(id, 'u1')).toEqual({ ok: true });
    expect(db.redeemCode(id, 'u2')).toEqual({ ok: true });
    expect(db.redeemCode(id, 'u3')).toEqual({ ok: false, reason: 'exhausted' });
    expect(db.getRedeemCode('g1', 'GHI').uses).toBe(2); // بقيت 2، لم "تسرّب" لمحاولة u3 الفاشلة
    new Database(tmpPath).prepare('UPDATE redeem_codes SET max_uses = 3 WHERE id = ?').run(id);
    expect(db.redeemCode(id, 'u3')).toEqual({ ok: true });
  });

  test('يعزل السيرفرات — كود سيرفر A لا يُستهلك من استدعاء بمعرّف سيرفر ثاني (نفس id رقمي، جداول منفصلة منطقياً بـ guild_id)', () => {
    const idA = db.createRedeemCode('guildA', 'SAME', 10, 1, null, 'admin1');
    const idB = db.createRedeemCode('guildB', 'SAME', 10, 1, null, 'admin1');
    expect(idA).not.toBe(idB);
    expect(db.redeemCode(idA, 'u1')).toEqual({ ok: true });
    expect(db.getRedeemCode('guildB', 'SAME').uses).toBe(0); // سيرفر B لم يتأثر
  });
});

describe('approvePromotionRequest — أصبحت ذرّية دفاعياً (كانت بلا حارس status=pending إطلاقاً)', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('طلب pending → تنجح، ترجع true', () => {
    const id = db.createPromotionRequest('u1', 'g1', 'member', 'staff', 100);
    expect(db.approvePromotionRequest(id, 'admin1')).toBe(true);
    expect(db.getPromotionRequest(id).status).toBe('approved');
  });

  test('استدعاء ثانٍ على نفس الطلب بعد الموافقة → false، لا يُعاد approved_by/approved_at (يمنع تنفيذ مضاعف لو استُخدمت بالمستقبل)', () => {
    const id = db.createPromotionRequest('u1', 'g1', 'member', 'staff', 100);
    expect(db.approvePromotionRequest(id, 'admin1')).toBe(true);
    expect(db.approvePromotionRequest(id, 'admin2')).toBe(false); // الباگ القديم: كانت ترجع بلا فحص وتكتب فوق admin1 بصمت
    expect(db.getPromotionRequest(id).approved_by).toBe('admin1'); // لم يُكتب فوقه
  });

  test('طلب مرفوض مسبقاً → false، لا يقلبه لموافَق', () => {
    const id = db.createPromotionRequest('u1', 'g1', 'member', 'staff', 100);
    new Database(tmpPath).prepare("UPDATE promotion_requests SET status = 'rejected' WHERE id = ?").run(id);
    expect(db.approvePromotionRequest(id, 'admin1')).toBe(false);
    expect(db.getPromotionRequest(id).status).toBe('rejected');
  });
});
