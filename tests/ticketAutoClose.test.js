const fs = require('fs');
const path = require('path');
const { Collection } = require('discord.js');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const BOT = 'bot1';
const HOUR = 'hours';

function makeWorld({ guildIds = ['guildA'] } = {}) {
  const dms = [];           // { userId, payload }
  const channels = new Map();
  const guilds = new Map();
  for (const gid of guildIds) {
    const guild = {
      id: gid, name: `Guild ${gid}`,
      channels: { cache: new Map(), fetch: async (id) => { if (!channels.has(id)) throw new Error('Unknown Channel'); return channels.get(id); } },
      members: { cache: new Map(), fetch: async () => null },
    };
    guilds.set(gid, guild);
  }
  const client = {
    user: { id: BOT, toString: () => `<@${BOT}>` },
    guilds: { cache: guilds, fetch: async (id) => guilds.get(id) },
    users: { fetch: async (id) => ({ id, send: jest.fn(async (payload) => { dms.push({ userId: id, payload }); }) }) },
  };
  const addChannel = (guildId, channelId, { failSend = false } = {}) => {
    const sends = [];
    const ch = {
      id: channelId, name: `ticket-${channelId}`, sends, deleted: false,
      send: jest.fn(async (payload) => { if (failSend) throw new Error('Missing Permissions'); sends.push(payload); }),
      delete: jest.fn(async () => { ch.deleted = true; }),
      messages: { fetch: async () => new Collection() },
    };
    channels.set(channelId, ch);
    guilds.get(guildId).channels.cache.set(channelId, ch);
    return ch;
  };
  return { client, guilds, dms, addChannel };
}

describe('إغلاق التذاكر الخاملة تلقائياً', () => {
  let db, tmpPath, cfg, job, world;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    cfg = require('../utils/configResolver');
    job = require('../utils/ticketInactivity');
    world = makeWorld({ guildIds: ['guildA', 'guildB'] });
  });
  afterEach(() => cleanupTestDb(tmpPath));

  const addTicket = (o = {}) => {
    const { guild = 'guildA', channel = 'c1', user = 'owner1', status = 'open', lastActivityHoursAgo = null, createdHoursAgo = 0, warnedHoursAgo = null, claimedBy = null } = o;
    const id = Number(db.db.prepare(`
      INSERT INTO tickets (guild_id, channel_id, user_id, status, claimed_by, created_at, last_activity_at, inactivity_warned_at)
      VALUES (?, ?, ?, ?, ?, datetime('now','localtime', ?), ${lastActivityHoursAgo === null ? 'NULL' : "datetime('now','localtime', ?)"}, ${warnedHoursAgo === null ? 'NULL' : "datetime('now','localtime', ?)"})
    `).run(...[guild, channel, user, status, claimedBy, `-${createdHoursAgo} hours`,
      ...(lastActivityHoursAgo === null ? [] : [`-${lastActivityHoursAgo} hours`]),
      ...(warnedHoursAgo === null ? [] : [`-${warnedHoursAgo} hours`])]).lastInsertRowid);
    return id;
  };
  const ticket = (id) => db.db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
  const run = (opts = {}) => job.checkInactiveTickets(world.client, { deleteDelayMs: 0, ...opts });
  const settle = () => new Promise(r => setTimeout(r, 15)); // يسمح لحذف القناة المؤجّل (0ms) بالتنفيذ

  test('معطّل افتراضياً: لا تحذير ولا إغلاق مهما طال الخمول', async () => {
    const ch = world.addChannel('guildA', 'c1');
    const id = addTicket({ createdHoursAgo: 5000 });
    await run();
    expect(ch.sends).toHaveLength(0);
    expect(ticket(id)).toMatchObject({ status: 'open', inactivity_warned_at: null });
  });

  test('بعد H ساعة خمول: تحذير واحد بالقناة وحجز inactivity_warned_at؛ التكرار لا يعيد التحذير', async () => {
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_HOURS', 48);
    const ch = world.addChannel('guildA', 'c1');
    const id = addTicket({ lastActivityHoursAgo: 49 });
    await run();
    expect(ch.sends).toHaveLength(1);
    expect(JSON.stringify(ch.sends[0])).toContain('owner1');
    expect(ticket(id).inactivity_warned_at).not.toBeNull();
    expect(ticket(id).status).toBe('open');
    await run(); await run();
    expect(ch.sends).toHaveLength(1);
  });

  test('نشاط حديث (أقل من H) لا يُحذَّر؛ التذكرة بلا نشاط مسجّل تُقاس من created_at', async () => {
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_HOURS', 48);
    const fresh = world.addChannel('guildA', 'c1'); const old = world.addChannel('guildA', 'c2');
    addTicket({ channel: 'c1', lastActivityHoursAgo: 10, createdHoursAgo: 500 });
    addTicket({ channel: 'c2', user: 'o2', createdHoursAgo: 100 }); // لا last_activity_at
    await run();
    expect(fresh.sends).toHaveLength(0);
    expect(old.sends).toHaveLength(1);
  });

  test('بعد التحذير ومرور المهلة بلا نشاط: تُغلق (بحساب البوت) وتُحفظ نسخة المحادثة وتُحذف القناة', async () => {
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_HOURS', 48);
    const ch = world.addChannel('guildA', 'c1');
    const id = addTicket({ lastActivityHoursAgo: 80, warnedHoursAgo: 25 });
    await run(); await settle();
    expect(ticket(id)).toMatchObject({ status: 'closed', closed_by: BOT });
    expect(db.db.prepare('SELECT content FROM ticket_transcripts WHERE ticket_id = ?').get(id)).toBeTruthy();
    expect(ch.deleted).toBe(true);
  });

  test('قبل انتهاء المهلة لا تُغلق', async () => {
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_HOURS', 48);
    world.addChannel('guildA', 'c1');
    const id = addTicket({ lastActivityHoursAgo: 80, warnedHoursAgo: 10 });
    await run();
    expect(ticket(id).status).toBe('open');
  });

  test('مهلة مخصّصة: GRACE=6 تُغلق بعد 7 ساعات من التحذير', async () => {
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_HOURS', 48);
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_GRACE_HOURS', 6);
    world.addChannel('guildA', 'c1');
    const id = addTicket({ lastActivityHoursAgo: 80, warnedHoursAgo: 7 });
    await run();
    expect(ticket(id).status).toBe('closed');
  });

  test('أي رسالة بعد التحذير تلغيه (touchTicketActivity) فلا يُغلق بعد المهلة', async () => {
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_HOURS', 48);
    world.addChannel('guildA', 'c1');
    const id = addTicket({ lastActivityHoursAgo: 80, warnedHoursAgo: 25 });
    expect(db.touchTicketActivity('c1')).toBe(1);
    expect(ticket(id).inactivity_warned_at).toBeNull();
    await run();
    expect(ticket(id).status).toBe('open');
  });

  test('الإغلاق يمنح نقاط الاستلام للموظف ويرسل DM + استبيان لصاحب التذكرة ويسجّل بقناة اللوق مع السبب', async () => {
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_HOURS', 48);
    cfg.setConfig('guildA', 'TICKET_CLAIM_POINTS', 7);
    cfg.setConfig('guildA', 'TICKET_LOG_CHANNEL_ID', 'log1');
    world.addChannel('guildA', 'c1'); const logCh = world.addChannel('guildA', 'log1');
    const id = addTicket({ lastActivityHoursAgo: 80, warnedHoursAgo: 25, claimedBy: 'staff1', status: 'claimed' });
    await run(); await settle();
    expect(db.getUser('staff1', 'guildA').points).toBe(7);
    expect(world.dms.some(d => d.userId === 'owner1' && JSON.stringify(d.payload).includes(`ticket_survey_${id}_5`))).toBe(true);
    const logEmbed = JSON.stringify(logCh.sends[0].embeds[0].data);
    expect(logEmbed).toContain(String(id));
    expect(logEmbed).toMatch(/عدم النشاط|خمول/);
  });

  test('مغلقة يدوياً بنفس اللحظة: لا إغلاق مزدوج ولا نقاط مزدوجة', async () => {
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_HOURS', 48);
    cfg.setConfig('guildA', 'TICKET_CLAIM_POINTS', 7);
    world.addChannel('guildA', 'c1');
    const id = addTicket({ lastActivityHoursAgo: 80, warnedHoursAgo: 25, claimedBy: 'staff1', status: 'claimed' });
    expect(db.closeTicket(id, 'humanMod')).toBe(true); // سبقنا مشرف
    await run(); await settle();
    expect(ticket(id).closed_by).toBe('humanMod');
    expect(db.getUser('staff1', 'guildA').points).toBe(0);
  });

  test('سباق حقيقي: مشرف يغلق تذكرة بعد أن اختارتها الوظيفة وقبل معالجتها — لا نقاط ولا نسخة ولا DM لها', async () => {
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_HOURS', 48);
    cfg.setConfig('guildA', 'TICKET_CLAIM_POINTS', 7);
    const ch1 = world.addChannel('guildA', 'c1'); world.addChannel('guildA', 'c2');
    const id1 = addTicket({ channel: 'c1', user: 'o1', lastActivityHoursAgo: 80, warnedHoursAgo: 25 });
    const id2 = addTicket({ channel: 'c2', user: 'o2', lastActivityHoursAgo: 80, warnedHoursAgo: 25, claimedBy: 'staff2', status: 'claimed' });
    ch1.messages.fetch = async () => { db.closeTicket(id2, 'humanMod'); return new Collection(); };
    await run(); await settle();
    expect(ticket(id1).closed_by).toBe(BOT);
    expect(ticket(id2).closed_by).toBe('humanMod');
    expect(db.getUser('staff2', 'guildA').points).toBe(0);
    expect(db.db.prepare('SELECT 1 x FROM ticket_transcripts WHERE ticket_id = ?').get(id2)).toBeUndefined();
    expect(world.dms.filter(d => d.userId === 'o2')).toHaveLength(0);
  });

  test('القناة محذوفة يدوياً: التذكرة تُغلق بسجلها بصمت بلا استثناء', async () => {
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_HOURS', 48);
    const id = addTicket({ channel: 'ghost', lastActivityHoursAgo: 80 }); // لا قناة بالعالم المحاكى
    await expect(run()).resolves.not.toThrow();
    expect(ticket(id)).toMatchObject({ status: 'closed', closed_by: BOT });
  });

  test('فشل إرسال التحذير (صلاحيات): يُحرَّر الحجز لتُعاد المحاولة، ولا تُغلق بلا تحذير', async () => {
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_HOURS', 48);
    world.addChannel('guildA', 'c1', { failSend: true });
    const id = addTicket({ lastActivityHoursAgo: 80 });
    await run();
    expect(ticket(id)).toMatchObject({ status: 'open', inactivity_warned_at: null });
  });

  test('عزل السيرفرات: B معطّل (افتراضي) فلا تُمس تذاكره؛ والساعات تُقاس لكل سيرفر', async () => {
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_HOURS', 48);
    cfg.setConfig('guildB', 'TICKET_AUTO_CLOSE_HOURS', 200);
    const a = world.addChannel('guildA', 'cA'); const b = world.addChannel('guildB', 'cB');
    addTicket({ guild: 'guildA', channel: 'cA', lastActivityHoursAgo: 60 });
    addTicket({ guild: 'guildB', channel: 'cB', user: 'oB', lastActivityHoursAgo: 60 }); // أقل من 200
    await run();
    expect(a.sends).toHaveLength(1);
    expect(b.sends).toHaveLength(0);
  });

  test('الحجوزات (قناة فارغة) والمغلقة لا تُعالَج', async () => {
    cfg.setConfig('guildA', 'TICKET_AUTO_CLOSE_HOURS', 48);
    const reserved = addTicket({ channel: '', lastActivityHoursAgo: 500 });
    world.addChannel('guildA', 'c1');
    const closed = addTicket({ channel: 'c1', status: 'closed', lastActivityHoursAgo: 500 });
    await run();
    expect(ticket(reserved)).toMatchObject({ status: 'open', inactivity_warned_at: null });
    expect(ticket(closed).inactivity_warned_at).toBeNull();
  });

  test('قيمة تالفة (سالبة/نص) = معطّل (الفشل الآمن: لا نغلق تذاكر بالخطأ)', async () => {
    const ch = world.addChannel('guildA', 'c1');
    const id = addTicket({ lastActivityHoursAgo: 5000 });
    for (const bad of [-5, 'abc', null]) {
      db.db.prepare("INSERT OR REPLACE INTO config_overrides (guild_id, key, value) VALUES ('guildA','TICKET_AUTO_CLOSE_HOURS', ?)").run(JSON.stringify(bad));
      await run();
    }
    expect(ch.sends).toHaveLength(0);
    expect(ticket(id).status).toBe('open');
  });
});

describe('تسجيل النشاط', () => {
  let db, tmpPath, job;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); job = require('../utils/ticketInactivity'); });
  afterEach(() => cleanupTestDb(tmpPath));
  const mk = (channel, status = 'open') => Number(db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, status, inactivity_warned_at) VALUES ('guildA', ?, 'u1', ?, datetime('now','localtime'))").run(channel, status).lastInsertRowid);

  test('رسالة عضو بقناة تذكرة مفتوحة تحدّث النشاط وتمسح التحذير', () => {
    const id = mk('c1');
    job.recordTicketActivity({ author: { bot: false }, guild: { id: 'guildA' }, channel: { id: 'c1' } });
    const row = db.db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
    expect(row.last_activity_at).not.toBeNull();
    expect(row.inactivity_warned_at).toBeNull();
  });
  test('رسائل البوتات وخارج السيرفر وقنوات غير التذاكر والمغلقة تُتجاهل', () => {
    const open = mk('c1'); const closed = mk('c2', 'closed');
    job.recordTicketActivity({ author: { bot: true }, guild: { id: 'guildA' }, channel: { id: 'c1' } });
    job.recordTicketActivity({ author: { bot: false }, guild: null, channel: { id: 'c1' } });
    job.recordTicketActivity({ author: { bot: false }, guild: { id: 'guildA' }, channel: { id: 'other' } });
    job.recordTicketActivity({ author: { bot: false }, guild: { id: 'guildA' }, channel: { id: 'c2' } });
    expect(db.db.prepare('SELECT last_activity_at a, inactivity_warned_at w FROM tickets WHERE id = ?').get(open)).toEqual({ a: null, w: expect.any(String) });
    expect(db.db.prepare('SELECT last_activity_at a FROM tickets WHERE id = ?').get(closed).a).toBeNull();
  });
  test('لا تُرمى أخطاء من الدالة أبداً (تُستدعى بكل رسالة)', () => {
    expect(() => job.recordTicketActivity({ author: { bot: false }, guild: { id: 'g' }, channel: null })).not.toThrow();
    expect(() => job.recordTicketActivity(undefined)).not.toThrow();
  });
});

describe('زر الإغلاق اليدوي بعد إعادة الهيكلة (انحدار)', () => {
  let db, tmpPath, handler;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); handler = require('../utils/ticketHandler'); jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); cleanupTestDb(tmpPath); });

  test('صاحب التذكرة يغلق: رد، نسخة محادثة، DM+استبيان، لوق، وحذف القناة بعد 5 ثوانٍ', async () => {
    require('../utils/configResolver').setConfig('guildA', 'TICKET_LOG_CHANNEL_ID', 'log1');
    const id = Number(db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id) VALUES ('guildA', 'c1', 'owner1')").run().lastInsertRowid);
    const dms = []; const logSends = []; const replies = [];
    const channel = { id: 'c1', name: 'ticket-c1', delete: jest.fn(async () => {}), messages: { fetch: async () => new Collection() } };
    const logChannel = { send: jest.fn(async (p) => { logSends.push(p); }) };
    const interaction = {
      customId: `ticket_close_${id}`, isButton: () => true, isStringSelectMenu: () => false,
      user: { id: 'owner1', toString: () => '<@owner1>' }, member: { permissions: { has: () => false }, roles: { cache: { has: () => false } }, guild: { id: 'guildA' } },
      guild: { id: 'guildA', name: 'G', channels: { cache: new Map([['log1', logChannel]]) } }, channel,
      client: { users: { fetch: async (uid) => ({ send: jest.fn(async (p) => { dms.push({ uid, p }); }) }) } },
      reply: async (m) => { replies.push(m); },
    };
    await handler.handleTicketInteraction(interaction);
    expect(replies[0].content).toMatch(/تُغلق التذكرة/);
    expect(db.db.prepare('SELECT status, closed_by FROM tickets WHERE id = ?').get(id)).toEqual({ status: 'closed', closed_by: 'owner1' });
    expect(db.db.prepare('SELECT 1 x FROM ticket_transcripts WHERE ticket_id = ?').get(id)).toBeTruthy();
    expect(dms.some(d => JSON.stringify(d.p).includes(`ticket_survey_${id}_1`))).toBe(true);
    expect(JSON.stringify(logSends[0].embeds[0].data)).not.toMatch(/عدم النشاط/); // لا حقل سبب بالإغلاق اليدوي
    expect(channel.delete).not.toHaveBeenCalled();
    jest.advanceTimersByTime(5000);
    expect(channel.delete).toHaveBeenCalledTimes(1);
  });

  test('إغلاق ثانٍ لنفس التذكرة: "مغلقة بالفعل" بلا تكرار', async () => {
    const id = Number(db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, status) VALUES ('guildA', 'c1', 'owner1', 'closed')").run().lastInsertRowid);
    const replies = [];
    const interaction = {
      customId: `ticket_close_${id}`, isButton: () => true, isStringSelectMenu: () => false,
      user: { id: 'owner1' }, member: { permissions: { has: () => false }, roles: { cache: { has: () => false } }, guild: { id: 'guildA' } },
      guild: { id: 'guildA' }, channel: { id: 'c1' }, reply: async (m) => { replies.push(m); },
    };
    await handler.handleTicketInteraction(interaction);
    expect(replies[0].content).toMatch(/مغلقة بالفعل/);
  });
});

describe('مفاتيح الإعداد الجديدة', () => {
  const { CONFIG_MANIFEST } = require('../utils/configManifest');
  const fields = Object.fromEntries(CONFIG_MANIFEST.flatMap(g => g.fields.map(f => [f.key, { ...f, group: g.groupKey }])));
  test('مسجّلة بمجموعة tickets بحدود صحيحة والافتراضيات الثابتة', () => {
    expect(fields.TICKET_AUTO_CLOSE_HOURS).toMatchObject({ type: 'number', integer: true, min: 0, max: 720, group: 'tickets' });
    expect(fields.TICKET_AUTO_CLOSE_GRACE_HOURS).toMatchObject({ type: 'number', integer: true, min: 1, max: 168, group: 'tickets' });
    const staticCfg = require('../utils/config');
    expect(staticCfg.TICKET_AUTO_CLOSE_HOURS).toBe(0);
    expect(staticCfg.TICKET_AUTO_CLOSE_GRACE_HOURS).toBe(24);
  });
  test.each(['en', 'ar', 'fr'])('تسميات بملف اللغة %s', (lang) => {
    const loc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'locales', `${lang}.json`), 'utf8'));
    for (const k of ['TICKET_AUTO_CLOSE_HOURS', 'TICKET_AUTO_CLOSE_GRACE_HOURS']) expect(typeof loc[`admin.systemConfig.field.${k}`]).toBe('string');
  });
});

describe('تسجيل الوظائف بـ events/ready.js', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'events', 'ready.js'), 'utf8');
  test('TempBanCheck كل دقيقة وTicketInactivityCheck كل 10 دقائق عبر runJob', () => {
    expect(src).toMatch(/runJob\('TempBanCheck', client, \(\) => checkDueTempBans\(client\)\);\s*\}, 60_000\)/);
    expect(src).toMatch(/runJob\('TicketInactivityCheck', client, \(\) => checkInactiveTickets\(client\)\);\s*\}, 600_000\)/);
  });
  test('messageCreate يسجّل نشاط التذاكر', () => {
    const mc = fs.readFileSync(path.join(__dirname, '..', 'events', 'messageCreate.js'), 'utf8');
    expect(mc).toMatch(/recordTicketActivity\(message\)/);
  });
});
