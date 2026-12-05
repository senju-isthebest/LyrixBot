const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('automodText', () => {
  const { normalizeForMatch: n, matchesWord: m } = require('../utils/automodText');
  test('يوحّد التشكيل والتطويل والألف والياء والتاء المربوطة والأحرف الخفية', () => {
    expect(n('مَدرَسـة')).toBe(n('مدرسه'));
    expect(n('إسلام')).toBe(n('اسلام'));
    expect(n('على')).toBe(n('علي'));
    expect(n('fu​ck')).toBe('fuck');
    expect(n('ＦＵＣＫ')).toBe('fuck'); // أحرف عريضة (NFKC)
  });
  test('contains: داخل كلمة أخرى يطابق (السلوك السابق)؛ whole: لا يطابق', () => {
    expect(m(n('classic'), 'ass', 'contains')).toBe(true);
    expect(m(n('classic'), 'ass', 'whole')).toBe(false);
    expect(m(n('you ass!'), 'ass', 'whole')).toBe(true);
    expect(m(n('ass'), 'ass', 'whole')).toBe(true);
  });
  test('whole يعمل بالعربية، والرموز الخاصة بالـ regex تُهرَّب، والكلمة الفارغة لا تطابق', () => {
    expect(m(n('هذا كلمة سيئة'), n('كلمة'), 'whole')).toBe(true);
    expect(m(n('a.b'), 'a.b', 'whole')).toBe(true);
    expect(m(n('axb'), 'a.b', 'whole')).toBe(false);
    expect(m(n('أي نص'), '', 'contains')).toBe(false);
    expect(m(n('أي نص'), '', 'whole')).toBe(false);
  });
});

describe('checkCustomAutomod', () => {
  let db, tmpPath, automod;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    automod = require('../utils/customAutomod');
    automod._recentMessages.clear();
  });
  afterEach(() => cleanupTestDb(tmpPath));

  function msg({ guild = 'guildA', content = 'hello', roles = [], admin = false, mentions = 0, member = undefined, bot = false } = {}) {
    const sent = [];
    const m = {
      content, guild: { id: guild, members: { fetch: async () => null } }, author: { id: 'u1', bot, toString: () => '<@u1>' },
      client: { user: { id: 'bot1' } },
      member: member === undefined ? { permissions: { has: () => admin }, roles: { cache: { some: (fn) => roles.some(id => fn({ id })) } } } : member,
      mentions: { users: { size: mentions }, roles: { size: 0 } },
      delete: jest.fn(async () => {}),
      channel: { send: jest.fn(() => { const p = Promise.resolve({ delete: async () => {} }); sent.push(1); return p; }) },
    };
    return m;
  }
  const rule = (o) => db.addCustomAutomodRule(o.guild || 'guildA', o.type, o.config || {}, o.action || 'delete', null, o.exempt || []);
  const hits = (id) => db.db.prepare('SELECT hit_count, last_hit_at FROM automod_custom_rules WHERE id = ?').get(id);

  test('كلمة محظورة تُحذف الرسالة وتُعدّ الإصابة، وغير المخالفة تمر', async () => {
    const id = rule({ type: 'banned_words', config: { words: ['spam'] } });
    const bad = msg({ content: 'this is SPAM' });
    expect(await automod.checkCustomAutomod(bad)).toBe(true);
    expect(bad.delete).toHaveBeenCalled();
    expect(hits(id).hit_count).toBe(1);
    expect(hits(id).last_hit_at).toBeTruthy();
    expect(await automod.checkCustomAutomod(msg({ content: 'fine' }))).toBe(false);
  });

  test('تجاوز بالتشكيل/التطويل/حرف خفي يُكشف، ووضع whole لا يظلم "classic"', async () => {
    rule({ type: 'banned_words', config: { words: ['كلمة'] } });
    expect(await automod.checkCustomAutomod(msg({ content: 'كَلِــمة' }))).toBe(true);
    expect(await automod.checkCustomAutomod(msg({ content: 'كل​مة' }))).toBe(true);
    rule({ type: 'banned_words', config: { words: ['ass'], matchMode: 'whole' } });
    expect(await automod.checkCustomAutomod(msg({ content: 'classic' }))).toBe(false);
    expect(await automod.checkCustomAutomod(msg({ content: 'you ass' }))).toBe(true);
  });

  test('عزل السيرفرات: قاعدة سيرفر A لا تطبَّق على سيرفر B ولا تُعدّ إصابة', async () => {
    const id = rule({ guild: 'guildA', type: 'banned_words', config: { words: ['spam'] } });
    const m = msg({ guild: 'guildB', content: 'spam' });
    expect(await automod.checkCustomAutomod(m)).toBe(false);
    expect(m.delete).not.toHaveBeenCalled();
    expect(hits(id).hit_count).toBe(0);
  });

  test('الأدمن والبوتات مستثنون؛ الرتبة المستثناة تتجاوز القاعدة', async () => {
    rule({ type: 'banned_words', config: { words: ['spam'] }, exempt: ['role1'] });
    expect(await automod.checkCustomAutomod(msg({ content: 'spam', admin: true }))).toBe(false);
    expect(await automod.checkCustomAutomod(msg({ content: 'spam', bot: true }))).toBe(false);
    expect(await automod.checkCustomAutomod(msg({ content: 'spam', roles: ['role1'] }))).toBe(false);
    expect(await automod.checkCustomAutomod(msg({ content: 'spam', roles: ['other'] }))).toBe(true);
  });

  test('عضو غير متاح (null) مع قاعدة فيها استثناءات: لا انهيار — القاعدة تُطبَّق', async () => {
    rule({ type: 'banned_words', config: { words: ['spam'] }, exempt: ['role1'] });
    const m = msg({ content: 'spam', member: null });
    await expect(automod.checkCustomAutomod(m)).resolves.toBe(true);
  });

  test('روابط الدعوة، CAPS، المنشن الجماعي', async () => {
    rule({ type: 'invite_links' }); rule({ type: 'caps_spam', config: { threshold: 70 } }); rule({ type: 'mention_spam', config: { threshold: 3 } });
    expect(await automod.checkCustomAutomod(msg({ content: 'join discord.gg/abc' }))).toBe(true);
    expect(await automod.checkCustomAutomod(msg({ content: 'HELLO EVERYONE LOOK HERE' }))).toBe(true);
    expect(await automod.checkCustomAutomod(msg({ content: 'hi', mentions: 3 }))).toBe(true);
    expect(await automod.checkCustomAutomod(msg({ content: 'hello world, normal text' }))).toBe(false);
  });

  test('سبام متكرر: يُفعَّل عند العتبة، والذاكرة تُنظَّف للخاملين', async () => {
    rule({ type: 'repeated_spam', config: { threshold: 3 } });
    expect(await automod.checkCustomAutomod(msg({ content: 'same' }))).toBe(false);
    expect(await automod.checkCustomAutomod(msg({ content: 'same' }))).toBe(false);
    expect(await automod.checkCustomAutomod(msg({ content: 'same' }))).toBe(true);
    automod._recentMessages.set('old:user', [{ content: 'x', ts: Date.now() - 10 * 60_000 }]);
    automod._pruneRecentMessages(Date.now() + 120_000);
    expect(automod._recentMessages.has('old:user')).toBe(false);
  });

  test('التنظيف يحدث تلقائياً أثناء الفحص العادي (لا يتطلب استدعاءً خارجياً)', async () => {
    rule({ type: 'repeated_spam', config: { threshold: 3 } });
    automod._recentMessages.set('old:user', [{ content: 'x', ts: Date.now() - 10 * 60_000 }]);
    const real = Date.now;
    Date.now = () => real() + 10 * 60_000; // الدقيقة المنقضية منذ آخر تنظيف
    try { await automod.checkCustomAutomod(msg({ content: 'hello' })); } finally { Date.now = real; }
    expect(automod._recentMessages.has('old:user')).toBe(false);
  });

  test('القاعدة المعطّلة لا تعمل', async () => {
    const id = rule({ type: 'banned_words', config: { words: ['spam'] } });
    db.updateCustomAutomodRule(id, 'guildA', { enabled: false });
    expect(await automod.checkCustomAutomod(msg({ content: 'spam' }))).toBe(false);
  });

  test('recordCustomAutomodHit مقيّد بالسيرفر', () => {
    const id = rule({ guild: 'guildA', type: 'invite_links' });
    expect(db.recordCustomAutomodHit(id, 'guildB')).toBe(false);
    expect(hits(id).hit_count).toBe(0);
    expect(db.recordCustomAutomodHit(id, 'guildA')).toBe(true);
  });
});
