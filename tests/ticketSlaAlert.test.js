const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

function makeWorld(guildIds = ['guildA']) {
  const channels = new Map();
  const guilds = new Map();
  for (const gid of guildIds) {
    guilds.set(gid, {
      id: gid,
      channels: { cache: new Map(), fetch: async (id) => { if (!channels.has(id)) throw new Error('Unknown Channel'); return channels.get(id); } },
    });
  }
  const client = { user: { id: 'bot1' }, guilds: { cache: guilds } };
  const addChannel = (guildId, channelId, { failSend = false } = {}) => {
    const sends = [];
    const ch = { id: channelId, sends, send: jest.fn(async (p) => { if (failSend) throw new Error('Missing Permissions'); sends.push(p); }) };
    channels.set(channelId, ch);
    guilds.get(guildId).channels.cache.set(channelId, ch);
    return ch;
  };
  return { client, addChannel };
}

describe('تنبيه تجاوز هدف أول رد (SLA)', () => {
  let db, tmpPath, cfg, sla, world;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    cfg = require('../utils/configResolver');
    sla = require('../utils/ticketSla');
    world = makeWorld(['guildA', 'guildB']);
  });
  afterEach(() => cleanupTestDb(tmpPath));

  const add = (o = {}) => {
    const { guild = 'guildA', channel = 'c1', user = 'owner1', status = 'open', minutesAgo = 120, firstResponse = false, reopenedMinutesAgo = null, dept = null } = o;
    return Number(db.db.prepare(`
      INSERT INTO tickets (guild_id, channel_id, user_id, status, created_at, first_response_at, reopened_at, department_id)
      VALUES (?, ?, ?, ?, datetime('now','localtime', ?), ${firstResponse ? "datetime('now','localtime')" : 'NULL'},
        ${reopenedMinutesAgo === null ? 'NULL' : "datetime('now','localtime', ?)"}, ?)
    `).run(...[guild, channel, user, status, `-${minutesAgo} minutes`, ...(reopenedMinutesAgo === null ? [] : [`-${reopenedMinutesAgo} minutes`]), dept]).lastInsertRowid);
  };
  const row = (id) => db.db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
  const enable = (guild = 'guildA', minutes = 30) => {
    cfg.setConfig(guild, 'TICKET_SLA_FIRST_RESPONSE_MINUTES', minutes);
    cfg.setConfig(guild, 'TICKET_SLA_ALERT_ENABLED', true);
  };

  test('معطّل افتراضياً: حتى مع هدف مضبوط لا تنبيه (المقاييس فقط)', async () => {
    cfg.setConfig('guildA', 'TICKET_SLA_FIRST_RESPONSE_MINUTES', 30);
    const ch = world.addChannel('guildA', 'c1'); add();
    await sla.checkSlaBreaches(world.client);
    expect(ch.sends).toHaveLength(0);
  });

  test('تفعيل بلا هدف (0): لا تنبيه', async () => {
    cfg.setConfig('guildA', 'TICKET_SLA_ALERT_ENABLED', true);
    const ch = world.addChannel('guildA', 'c1'); add();
    await sla.checkSlaBreaches(world.client);
    expect(ch.sends).toHaveLength(0);
  });

  test('تجاوز الهدف: تنبيه واحد بالقناة مع منشن رتبة الطاقم + إشعار للوحة، والتكرار لا يعيده', async () => {
    enable(); cfg.setConfig('guildA', 'TICKET_STAFF_ROLE_ID', '555555555555555555');
    const ch = world.addChannel('guildA', 'c1'); const id = add({ minutesAgo: 45 });
    await sla.checkSlaBreaches(world.client);
    expect(ch.sends).toHaveLength(1);
    expect(JSON.stringify(ch.sends[0])).toContain('<@&555555555555555555>');
    expect(ch.sends[0].allowedMentions).toEqual({ roles: ['555555555555555555'] });
    expect(row(id).sla_breach_notified_at).not.toBeNull();
    const notes = db.db.prepare('SELECT * FROM notifications WHERE guild_id = ?').all('guildA');
    expect(notes).toHaveLength(1);
    expect(notes[0].user_id).toBeNull();
    await sla.checkSlaBreaches(world.client); await sla.checkSlaBreaches(world.client);
    expect(ch.sends).toHaveLength(1);
    expect(db.db.prepare('SELECT COUNT(*) c FROM notifications').get().c).toBe(1);
  });

  test('رتبة القسم تتقدّم على رتبة الطاقم العامة', async () => {
    enable(); cfg.setConfig('guildA', 'TICKET_STAFF_ROLE_ID', '555555555555555555');
    const depId = Number(db.addTicketDepartment('guildA', 'Billing', null, null, '777777777777777777'));
    const ch = world.addChannel('guildA', 'c1');
    add({ dept: depId });
    await sla.checkSlaBreaches(world.client);
    expect(JSON.stringify(ch.sends[0])).toContain('<@&777777777777777777>');
    expect(JSON.stringify(ch.sends[0])).not.toContain('<@&555555555555555555>');
  });

  test('لا تنبيه: ضمن الهدف، أُجيب عليها، مغلقة، أو حجز بلا قناة', async () => {
    enable();
    const chA = world.addChannel('guildA', 'c1'); const chB = world.addChannel('guildA', 'c2'); const chC = world.addChannel('guildA', 'c3');
    add({ channel: 'c1', minutesAgo: 10 });
    add({ channel: 'c2', user: 'o2', minutesAgo: 500, firstResponse: true });
    add({ channel: 'c3', user: 'o3', minutesAgo: 500, status: 'closed' });
    add({ channel: '', user: 'o4', minutesAgo: 500 });
    await sla.checkSlaBreaches(world.client);
    expect(chA.sends.length + chB.sends.length + chC.sends.length).toBe(0);
  });

  test('الوقت يُقاس من إعادة الفتح لا من الإنشاء الأصلي', async () => {
    enable();
    const ch = world.addChannel('guildA', 'c1');
    add({ minutesAgo: 10000, reopenedMinutesAgo: 5 });
    await sla.checkSlaBreaches(world.client);
    expect(ch.sends).toHaveLength(0);
  });

  test('عزل السيرفرات: هدف/تفعيل سيرفر A لا يؤثر على B', async () => {
    enable('guildA');
    const chA = world.addChannel('guildA', 'c1'); const chB = world.addChannel('guildB', 'cb1');
    add({ guild: 'guildA', channel: 'c1' }); add({ guild: 'guildB', channel: 'cb1', user: 'ob' });
    await sla.checkSlaBreaches(world.client);
    expect(chA.sends).toHaveLength(1);
    expect(chB.sends).toHaveLength(0);
    expect(db.db.prepare("SELECT COUNT(*) c FROM notifications WHERE guild_id = 'guildB'").get().c).toBe(0);
  });

  test('فشل الإرسال: الحجز يُحرَّر ولا إشعار، ثم يُعاد بنجاح لاحقاً (مرة واحدة)', async () => {
    enable();
    const ch = world.addChannel('guildA', 'c1', { failSend: true }); const id = add();
    await sla.checkSlaBreaches(world.client);
    expect(row(id).sla_breach_notified_at).toBeNull();
    expect(db.db.prepare('SELECT COUNT(*) c FROM notifications').get().c).toBe(0);
    const ok = world.addChannel('guildA', 'c1'); // نفس القناة تعمل الآن
    await sla.checkSlaBreaches(world.client);
    expect(ok.sends).toHaveLength(1);
    expect(row(id).sla_breach_notified_at).not.toBeNull();
    expect(ch.sends).toHaveLength(0);
  });

  test('سباق: حجزان متزامنان على نفس التذكرة — واحد فقط ينجح', () => {
    const id = add();
    expect(db.claimSlaBreachAlert(id)).toBe(true);
    expect(db.claimSlaBreachAlert(id)).toBe(false);
    expect(db.releaseSlaBreachAlert(id)).toBe(true);
    expect(db.claimSlaBreachAlert(id)).toBe(true);
  });

  test('إعادة الفتح تصفّر الحجز (تنبيه جديد للدورة الجديدة) والتراجع يعيده كما كان', () => {
    const id = add({ status: 'closed' });
    db.db.prepare("UPDATE tickets SET closed_at = datetime('now','localtime'), sla_breach_notified_at = datetime('now','localtime') WHERE id = ?").run(id);
    const before = db.reopenTicketClaim(id, 'guildA', 1, 7);
    expect(before).toBeTruthy();
    expect(row(id).sla_breach_notified_at).toBeNull();
    expect(db.revertReopenClaim(before)).toBe(true);
    expect(row(id).sla_breach_notified_at).not.toBeNull();
  });

  test('قناة محذوفة: لا انهيار، لا حجز، ولا تنبيه (مهمة الخمول تتولى إغلاق السجل)', async () => {
    enable(); const id = add({ channel: 'ghost' });
    await expect(sla.checkSlaBreaches(world.client)).resolves.toBeUndefined();
    expect(row(id).sla_breach_notified_at).toBeNull();
  });
});
