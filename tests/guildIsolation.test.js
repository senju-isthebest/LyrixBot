const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('عزل السيرفرات — طلبات التقديم (Applications IDOR)', () => {
  let db;
  let tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => { cleanupTestDb(tmpPath); });

  test('getApplicationById يرجع null لو الطلب يخص سيرفر ثاني', () => {
    const id = db.createApplication('user1', 'guildA', 'edara', { question1: 'a' });
    expect(db.getApplicationById(id, 'guildA')).not.toBeNull();
    expect(db.getApplicationById(id, 'guildB')).toBeUndefined();
  });

  test('getApplicationById بدون guildId (استدعاء داخلي قديم) لسا يرجع الصف — توافق خلفي', () => {
    const id = db.createApplication('user1', 'guildA', 'edara', { question1: 'a' });
    expect(db.getApplicationById(id)).toBeDefined();
  });

  test('resolveApplication يفشل (ما يحسم الطلب) لو guildId ما يطابق صاحب الطلب الفعلي', () => {
    const id = db.createApplication('user1', 'guildA', 'edara', { question1: 'a' });
    const result = db.resolveApplication(id, 'accepted', 'admin1', null, 'guildB');
    expect(result).toBe(false);
    expect(db.getApplicationById(id, 'guildA').status).toBe('pending');
  });

  test('resolveApplication ينجح لو guildId يطابق فعلاً', () => {
    const id = db.createApplication('user1', 'guildA', 'edara', { question1: 'a' });
    const result = db.resolveApplication(id, 'accepted', 'admin1', null, 'guildA');
    expect(result).toBe(true);
    expect(db.getApplicationById(id, 'guildA').status).toBe('accepted');
  });
});

describe('عزل السيرفرات — الاقتراحات (Suggestions IDOR)', () => {
  let db;
  let tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => { cleanupTestDb(tmpPath); });

  test('getSuggestion يرجع undefined لو الاقتراح يخص سيرفر ثاني', () => {
    const id = db.createSuggestion('guildA', 'user1', 'اقتراح تجريبي');
    expect(db.getSuggestion(id, 'guildA')).toBeDefined();
    expect(db.getSuggestion(id, 'guildB')).toBeUndefined();
  });

  test('setSuggestionStatus ما يغيّر الحالة لو guildId خاطئ — يمنع تعديل/كتابة على رسالة سيرفر آخر', () => {
    const id = db.createSuggestion('guildA', 'user1', 'اقتراح تجريبي');
    const changed = db.setSuggestionStatus(id, 'approved', 'admin1', null, ['pending', 'considering'], 'guildB');
    expect(changed).toBe(false);
    expect(db.getSuggestion(id, 'guildA').status).toBe('pending');
  });

  test('setSuggestionStatus ينجح لو guildId صحيح', () => {
    const id = db.createSuggestion('guildA', 'user1', 'اقتراح تجريبي');
    const changed = db.setSuggestionStatus(id, 'approved', 'admin1', null, ['pending', 'considering'], 'guildA');
    expect(changed).toBe(true);
    expect(db.getSuggestion(id, 'guildA').status).toBe('approved');
  });
});

describe('عزل السيرفرات — طلبات حذف البيانات (Data Deletion IDOR)', () => {
  let db;
  let tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => { cleanupTestDb(tmpPath); });

  test('executeDataDeletion يرفض تنفيذ طلب يخص سيرفر ثاني حتى لو الـ id صحيح', () => {
    const id = db.createDataDeletionRequest('guildA', 'user1');
    const result = db.executeDataDeletion(id, 'admin1', 'guildB');
    expect(result).toBe(false);
    expect(db.getPendingDeletionRequests('guildA').some(r => r.id === id)).toBe(true);
  });

  test('executeDataDeletion ينجح لو guildId يطابق السيرفر الفعلي لصاحب الطلب', () => {
    const id = db.createDataDeletionRequest('guildA', 'user1');
    const result = db.executeDataDeletion(id, 'admin1', 'guildA');
    expect(result).toBe(true);
    expect(db.getPendingDeletionRequests('guildA').some(r => r.id === id)).toBe(false);
  });
});

describe('طلبات بروفايل البوت — دورة حياة إعادة المحاولة الآمنة (Must finish #4)', () => {
  let db;
  let tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => { cleanupTestDb(tmpPath); });

  test('claimBotProfileRequest ينجح مرة وحدة فقط — يمنع معالجة مزدوجة عند ضغط أونرين بنفس اللحظة', () => {
    const id = db.createBotProfileRequest(1, 'guildA', 'user1', 'guild_accent', '#111111', '#7f5af0');
    expect(db.claimBotProfileRequest(id, 'owner1')).toBe(true);
    expect(db.claimBotProfileRequest(id, 'owner2')).toBe(false); // انحسم مسبقاً
    expect(db.getBotProfileRequest(id).status).toBe('processing');
  });

  test('finalizeBotProfileRequest(success=false) ينقل الحالة لـ failed مع رسالة الخطأ — ما يصير approved أبداً لو التنفيذ فشل', () => {
    const id = db.createBotProfileRequest(1, 'guildA', 'user1', 'username', 'Old', 'New');
    db.claimBotProfileRequest(id, 'owner1');
    const finalized = db.finalizeBotProfileRequest(id, false, 'Discord rate limit');
    expect(finalized).toBe(true);
    const req = db.getBotProfileRequest(id);
    expect(req.status).toBe('failed');
    expect(req.error_message).toBe('Discord rate limit');
  });

  test('finalizeBotProfileRequest(success=true) ينقل الحالة لـ approved فقط لو كانت processing فعلاً', () => {
    const id = db.createBotProfileRequest(1, 'guildA', 'user1', 'username', 'Old', 'New');
    expect(db.finalizeBotProfileRequest(id, true)).toBe(false);
    expect(db.getBotProfileRequest(id).status).toBe('pending');

    db.claimBotProfileRequest(id, 'owner1');
    expect(db.finalizeBotProfileRequest(id, true)).toBe(true);
    expect(db.getBotProfileRequest(id).status).toBe('approved');
  });

  test('reclaimFailedBotProfileRequest يعيد فتح طلب failed فقط — الزر "إعادة المحاولة" الفعلي', () => {
    const id = db.createBotProfileRequest(1, 'guildA', 'user1', 'username', 'Old', 'New');
    db.claimBotProfileRequest(id, 'owner1');
    db.finalizeBotProfileRequest(id, false, 'rate limited');

    expect(db.reclaimFailedBotProfileRequest(id)).toBe(true);
    const req = db.getBotProfileRequest(id);
    expect(req.status).toBe('processing');
    expect(req.error_message).toBeNull(); // يُمسح عند إعادة المحاولة

    // نجاح إعادة المحاولة هالمرة:
    expect(db.finalizeBotProfileRequest(id, true)).toBe(true);
    expect(db.getBotProfileRequest(id).status).toBe('approved');
  });

  test('reclaimFailedBotProfileRequest يفشل لو الطلب مو بحالة failed (يمنع إعادة محاولة مزدوجة)', () => {
    const id = db.createBotProfileRequest(1, 'guildA', 'user1', 'username', 'Old', 'New');
    expect(db.reclaimFailedBotProfileRequest(id)).toBe(false); // لسا pending
  });

  test('rejectBotProfileRequest ينجح فقط من pending', () => {
    const id = db.createBotProfileRequest(1, 'guildA', 'user1', 'username', 'Old', 'New');
    expect(db.rejectBotProfileRequest(id, 'owner1')).toBe(true);
    expect(db.getBotProfileRequest(id).status).toBe('rejected');
    // محاولة رفض ثانية لطلب انحسم مسبقاً لازم تفشل
    expect(db.rejectBotProfileRequest(id, 'owner2')).toBe(false);
  });

  test('getBotProfileRequestHistory يرجع طلبات هذا السيرفر فقط، بأحدث ترتيب', () => {
    const a1 = db.createBotProfileRequest(1, 'guildA', 'user1', 'username', 'Old', 'New1');
    const a2 = db.createBotProfileRequest(1, 'guildA', 'user1', 'username', 'New1', 'New2');
    db.createBotProfileRequest(1, 'guildB', 'user2', 'username', 'Old', 'X');

    const history = db.getBotProfileRequestHistory('guildA');
    expect(history.map(r => r.id)).toEqual([a2, a1]); // الأحدث أولاً
    expect(history.every(r => r.guild_id === 'guildA')).toBe(true);
  });
});

describe('configManifest — حقول تحتاج تحذير إعادة ضبط عند الاستنساخ (Must finish #6)', () => {
  const { CROSS_GUILD_REFERENCE_FIELDS, ALL_MANIFEST_KEYS } = require('../utils/configManifest');

  test('كل الحقول من نوع role/roleList/channel/channelList مدرجة فعلاً', () => {
    expect(CROSS_GUILD_REFERENCE_FIELDS).toEqual(expect.arrayContaining([
      'TICKET_STAFF_ROLE_ID', 'TICKET_CATEGORY_ID', 'TICKET_LOG_CHANNEL_ID',
      'ALLOWED_ADMIN_ROLE_IDS', 'ALLOWED_ROLE_IDS',
    ]));
  });

  test('كل مفتاح بـ CROSS_GUILD_REFERENCE_FIELDS موجود فعلاً بـ ALL_MANIFEST_KEYS (لا مفاتيح وهمية)', () => {
    CROSS_GUILD_REFERENCE_FIELDS.forEach((key) => {
      expect(ALL_MANIFEST_KEYS).toContain(key);
    });
  });
});

describe('حالة السيرفر النشط بالخاص للأونر (dmHandler.js multi-guild fix)', () => {
  let db;
  let tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => { cleanupTestDb(tmpPath); });

  test('getOwnerActiveGuild يرجع null قبل أي اختيار', () => {
    expect(db.getOwnerActiveGuild('owner1')).toBeNull();
  });

  test('setOwnerActiveGuild يحفظ الاختيار ويقدر يستبدله (upsert، مو صف جديد كل مرة)', () => {
    db.setOwnerActiveGuild('owner1', 'guildA');
    expect(db.getOwnerActiveGuild('owner1')).toBe('guildA');

    db.setOwnerActiveGuild('owner1', 'guildB');
    expect(db.getOwnerActiveGuild('owner1')).toBe('guildB');
    expect(db.db.prepare('SELECT COUNT(*) c FROM owner_dm_state WHERE owner_user_id = ?').get('owner1').c).toBe(1);
  });

  test('اختيار أونر واحد ما يأثر على أونر ثاني', () => {
    db.setOwnerActiveGuild('owner1', 'guildA');
    db.setOwnerActiveGuild('owner2', 'guildB');
    expect(db.getOwnerActiveGuild('owner1')).toBe('guildA');
    expect(db.getOwnerActiveGuild('owner2')).toBe('guildB');
  });
});

describe('resolveTrackingGuild — لا يخمن أول سيرفر بالكاش، وTRACKING_CHANNEL_IDS صارت لكل سيرفر', () => {
  let db, tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => { cleanupTestDb(tmpPath); });

  test('سيرفر جديد بلا تخصيص يرث [] الآن — لا يعد يرث قنوات سيرفر آخر (كانت TRACKING_CHANNEL_IDS ثابتاً عالمياً)', () => {
    const { getConfig } = require('../utils/configResolver');
    expect(getConfig('brandNewGuild', 'TRACKING_CHANNEL_IDS')).toEqual([]);
  });

  test('يلاقي السيرفر الفعلي المالك للقنوات المتتبَّعة *الخاصة به* حتى لو مو أول سيرفر بالكاش', () => {
    const { resolveTrackingGuild } = require('../utils/tracking/pointsEngine');
    const { setConfig } = require('../utils/configResolver');

    function fakeGuild(id, channelIds) {
      return { id, channels: { cache: { has: (cid) => channelIds.includes(cid) } } };
    }

    setConfig('correct', 'TRACKING_CHANNEL_IDS', ['channelX']);
    const wrongFirstGuild = fakeGuild('wrong', ['unrelated']);
    const correctGuild = fakeGuild('correct', ['channelX']);
    const fakeClient = { guilds: { cache: new Map([['wrong', wrongFirstGuild], ['correct', correctGuild]]) } };

    expect(resolveTrackingGuild(fakeClient).id).toBe('correct');
  });

  test('عزل حقيقي بين سيرفرين: قناة سيرفر A المتتبَّعة ما تُطابق سيرفر B حتى لو نفس المعرّف موجود بكاشه', () => {
    const { resolveTrackingGuild } = require('../utils/tracking/pointsEngine');
    const { setConfig } = require('../utils/configResolver');

    function fakeGuild(id, channelIds) {
      return { id, channels: { cache: { has: (cid) => channelIds.includes(cid) } } };
    }

    setConfig('guildA', 'TRACKING_CHANNEL_IDS', ['sharedLookingId']);
    const guildA = fakeGuild('guildA', ['sharedLookingId']);
    const guildB = fakeGuild('guildB', ['sharedLookingId']);
    const fakeClient = { guilds: { cache: new Map([['guildB', guildB], ['guildA', guildA]]) } };

    expect(resolveTrackingGuild(fakeClient).id).toBe('guildA');
  });

  test('يرجع null صراحة لو محد يملك أي من القنوات المتتبَّعة — بدل تخمين خاطئ', () => {
    const { resolveTrackingGuild } = require('../utils/tracking/pointsEngine');
    function fakeGuild(id, channelIds) {
      return { id, channels: { cache: { has: (cid) => channelIds.includes(cid) } } };
    }
    const fakeClient = { guilds: { cache: new Map([['g1', fakeGuild('g1', ['nope'])]]) } };
    expect(resolveTrackingGuild(fakeClient)).toBeNull();
  });
});

describe('ALLOWED_COMMAND_CHANNEL_IDS — كان يعطّل أوامر الاقتصاد الأساسية بأي سيرفر جديد', () => {
  let db, tmpPath;

  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => { delete process.env.GUILD_ID; cleanupTestDb(tmpPath); });

  test('سيرفر جديد بلا تخصيص يرث [] الآن (بلا تقييد) — لم يعد يرث القنوات القديمة', () => {
    const { getConfig } = require('../utils/configResolver');
    expect(getConfig('brandNewGuild', 'ALLOWED_COMMAND_CHANNEL_IDS')).toEqual([]);
  });

  test('أدمن يقدر يضبط قنوات سيرفره الفعلية — تحل محل الثابت العالمي تماماً', () => {
    const { getConfig } = require('../utils/configResolver');
    db.setConfigOverride('myGuild', 'ALLOWED_COMMAND_CHANNEL_IDS', ['my_real_channel']);
    expect(getConfig('myGuild', 'ALLOWED_COMMAND_CHANNEL_IDS')).toEqual(['my_real_channel']);
  });

  test('أدمن يقدر يفرّغها عمداً ليسمح للأوامر تشتغل بكل قناة بسيرفره', () => {
    const { getConfig } = require('../utils/configResolver');
    db.setConfigOverride('openGuild', 'ALLOWED_COMMAND_CHANNEL_IDS', []);
    expect(getConfig('openGuild', 'ALLOWED_COMMAND_CHANNEL_IDS')).toEqual([]);
  });
});
