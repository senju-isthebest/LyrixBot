const { evaluateScamLinks, extractLinks, registrable } = require('../utils/scamLinks');

describe('evaluateScamLinks (بلا شبكة)', () => {
  test.each([
    ['free nitro https://discord-nitro-gift.com/claim', 'انتحال'],
    ['https://disc0rd.gift/abc', 'انتحال'],
    ['steam giveaway http://steamcommunlty-trade.ru/x', 'انتحال'],
    ['http://192.168.1.5/login', 'IP'],
    ['https://discord.com@evil.example/login', 'مخادع'],
    ['https://xn--dscord-9ya.com/', 'punycode'],
    ['www.n1tro-free.net', 'انتحال'],
  ])('يحجب: %s', (msg, why) => { expect(evaluateScamLinks(msg, {})).toContain(why); });

  test.each([
    'https://discord.com/channels/1/2', 'https://support.discord.com/hc', 'https://discord.gg/example', 'https://cdn.discordapp.com/a.png',
    'https://store.steampowered.com/app/10', 'https://steamcommunity.com/id/x', 'https://github.com/a/b', 'https://example.co.uk/p', 'no links here', 'discord is fun, steam sale!',
  ])('لا يحجب الرسالة السليمة: %s', (msg) => { expect(evaluateScamLinks(msg, {})).toBeNull(); });

  test('القائمة المخصصة تشمل النطاقات الفرعية فقط (لا تطابق جزئي بالنص)', () => {
    const cfg = { blockedDomains: ['evil.example'] };
    expect(evaluateScamLinks('https://evil.example/a', cfg)).toContain('محظور');
    expect(evaluateScamLinks('https://a.b.evil.example/a', cfg)).toContain('محظور');
    expect(evaluateScamLinks('https://notevil.example/a', cfg)).toBeNull();
    expect(evaluateScamLinks('https://evil.example.org/a', cfg)).toBeNull();
  });

  test('المختصِرات تُحجب بالخيار فقط', () => {
    expect(evaluateScamLinks('https://bit.ly/abc', {})).toBeNull();
    expect(evaluateScamLinks('https://bit.ly/abc', { blockShorteners: true })).toContain('مختصَر');
  });

  test('الحد الأقصى 20 رابطاً وروابط مشوّهة لا ترمي', () => {
    expect(() => evaluateScamLinks('http://[::bad ' + 'https://a.example '.repeat(50), {})).not.toThrow();
    expect(extractLinks('https://a.example '.repeat(50))).toHaveLength(20);
  });

  test('registrable يتعامل مع co.uk', () => {
    expect(registrable('a.b.example.co.uk')).toBe('example.co.uk');
    expect(registrable('x.discord.com')).toBe('discord.com');
  });

  test('أداء: نص ضخم بلا روابط/بروابط كثيرة ينتهي سريعاً (لا ReDoS)', () => {
    const t0 = Date.now();
    evaluateScamLinks('a'.repeat(100000) + ' http://' + 'a.'.repeat(5000) + 'com', {});
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});

describe('تكامل: checkCustomAutomod + مسار اللوحة', () => {
  const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
  const { startTestApp } = require('./helpers/testApp');
  let db, tmpPath, app;
  beforeEach(async () => {
    ({ db, tmpPath } = freshTestDb());
    app = await startTestApp(require('../dashboard/routes/admin/automod-custom'), { db, setFlash: jest.fn(), discordApi: {} }, { guildId: 'guildA' });
  });
  afterEach(async () => { await app.close(); cleanupTestDb(tmpPath); });
  const add = (body) => fetch(`${app.baseUrl}/admin/automod-custom/add`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const msg = (guildId, content) => ({ guild: { id: guildId }, author: { id: 'u', bot: false }, member: { permissions: { has: () => false }, roles: { cache: { some: () => false } } }, channel: { id: 'c', send: jest.fn(() => Promise.resolve({ delete: () => Promise.resolve() })) }, content, delete: jest.fn(() => Promise.resolve()), client: { user: { id: 'b' } } });

  test('إضافة قاعدة تصيّد صالحة تُحفظ مع إعداداتها؛ نطاق خبيث يُرفض', async () => {
    await add({ rule_type: 'scam_links', config_value: 'evil.example, bad.tld', block_shorteners: 'on' });
    const rules = db.getCustomAutomodRules('guildA');
    expect(rules).toHaveLength(1);
    expect(rules[0].config).toEqual({ blockedDomains: ['evil.example', 'bad.tld'], blockShorteners: true });
    await add({ rule_type: 'scam_links', config_value: "x'; DROP TABLE--" });
    expect(db.getCustomAutomodRules('guildA')).toHaveLength(1);
  });

  test('رسالة تصيّد تُحذف؛ سليمة لا؛ وقاعدة سيرفر آخر لا تنطبق (عزل)', async () => {
    const { checkCustomAutomod } = require('../utils/customAutomod');
    db.addCustomAutomodRule('guildA', 'scam_links', {}, 'delete', null, []);
    const bad = msg('guildA', 'claim https://discord-gift-nitro.com');
    expect(await checkCustomAutomod(bad)).toBe(true);
    expect(bad.delete).toHaveBeenCalled();
    const ok = msg('guildA', 'see https://discord.com/channels/1/2');
    expect(await checkCustomAutomod(ok)).toBe(false);
    const other = msg('guildB', 'claim https://discord-gift-nitro.com');
    expect(await checkCustomAutomod(other)).toBe(false);
    expect(other.delete).not.toHaveBeenCalled();
  });
});
