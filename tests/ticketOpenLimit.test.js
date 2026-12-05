const fs = require('fs');
const path = require('path');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('حد التذاكر المفتوحة لكل عضو', () => {
  let db, tmpPath, handler, cfg;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    cfg = require('../utils/configResolver');
    for (const g of ['guildA', 'guildB']) cfg.setConfig(g, 'TICKET_CATEGORY_ID', '999999999999999999');
    handler = require('../utils/ticketHandler');
  });
  afterEach(() => cleanupTestDb(tmpPath));

  function open(user = 'u1', guildId = 'guildA', created = []) {
    const replies = [];
    const interaction = {
      guildId, user: { id: user, username: user, tag: `${user}#0` }, client: { user: { id: 'bot1' } },
      guild: {
        id: guildId, name: 'G', channels: {
          cache: new Map(),
          create: async (opts) => {
            await new Promise(r => setTimeout(r, 30));
            const ch = { id: String(100000000000000000n + BigInt(created.length)), send: async () => {}, toString() { return `<#${this.id}>`; }, opts };
            created.push(ch); return ch;
          },
        },
      },
      reply: async (m) => { replies.push(m.content); }, deferReply: async () => {}, editReply: async (m) => { replies.push(m.content); },
    };
    return { replies, run: () => handler.openTicket(interaction) };
  }
  const openCount = (u = 'u1', g = 'guildA') => db.db.prepare("SELECT COUNT(*) c FROM tickets WHERE user_id=? AND guild_id=? AND status!='closed'").get(u, g).c;

  test('الافتراضي 1: التذكرة الثانية تُرفض (السلوك القديم محفوظ)', async () => {
    const created = [];
    await open('u1', 'guildA', created).run();
    const second = open('u1', 'guildA', created);
    await second.run();
    expect(created).toHaveLength(1);
    expect(second.replies[0]).toMatch(/عندك تذكرة مفتوحة/);
  });

  test('حد 2: اثنتان متتاليتان تنجحان والثالثة تُرفض برسالة تذكر الحد', async () => {
    cfg.setConfig('guildA', 'TICKET_MAX_OPEN_PER_USER', 2);
    const created = [];
    await open('u1', 'guildA', created).run();
    await open('u1', 'guildA', created).run();
    const third = open('u1', 'guildA', created);
    await third.run();
    expect(created).toHaveLength(2);
    expect(openCount()).toBe(2);
    expect(third.replies[0]).toMatch(/الأقصى/);
    expect(third.replies[0]).toMatch(/2/);
  });

  test('حد 2 مع 4 ضغطات متزامنة: تُنشأ تذكرتان فقط (ذرية)', async () => {
    cfg.setConfig('guildA', 'TICKET_MAX_OPEN_PER_USER', 2);
    const created = [];
    await Promise.all([1, 2, 3, 4].map(() => open('u1', 'guildA', created).run()));
    expect(created).toHaveLength(2);
    expect(openCount()).toBe(2);
  });

  test('التذاكر المغلقة لا تُحسب', async () => {
    cfg.setConfig('guildA', 'TICKET_MAX_OPEN_PER_USER', 2);
    const ins = db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, status) VALUES ('guildA', ?, 'u1', 'closed')");
    ins.run('c1'); ins.run('c2'); ins.run('c3');
    const created = [];
    await open('u1', 'guildA', created).run();
    await open('u1', 'guildA', created).run();
    expect(created).toHaveLength(2);
  });

  test('الحجز المعلّق القديم (أكثر من دقيقتين) لا يستهلك الحد', async () => {
    cfg.setConfig('guildA', 'TICKET_MAX_OPEN_PER_USER', 2);
    db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, created_at) VALUES ('guildA','','u1', datetime('now','localtime','-5 minutes'))").run();
    db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id) VALUES ('guildA','777','u1')").run();
    const created = [];
    await open('u1', 'guildA', created).run();
    expect(created).toHaveLength(1); // 1 حقيقية + الجديدة = 2
  });

  test('عزل السيرفرات: حد سيرفر B لا يغيّر سيرفر A، والعدّ لكل سيرفر', async () => {
    cfg.setConfig('guildB', 'TICKET_MAX_OPEN_PER_USER', 3);
    const created = [];
    await open('u1', 'guildA', created).run();
    await open('u1', 'guildA', created).run();
    await open('u1', 'guildB', created).run();
    await open('u1', 'guildB', created).run();
    expect(openCount('u1', 'guildA')).toBe(1);
    expect(openCount('u1', 'guildB')).toBe(2);
  });

  test('قيمة تالفة بالقاعدة (0 أو سالبة أو نص) تُعامَل كـ 1 — لا تعطّل الفتح ولا ترفعه', async () => {
    for (const bad of [0, -3, 'abc', null]) {
      db.db.prepare('DELETE FROM tickets').run();
      db.db.prepare("INSERT OR REPLACE INTO config_overrides (guild_id, key, value) VALUES ('guildA','TICKET_MAX_OPEN_PER_USER', ?)").run(JSON.stringify(bad));
      const created = [];
      await open('u1', 'guildA', created).run();
      await open('u1', 'guildA', created).run();
      expect(created).toHaveLength(1);
    }
  });

  test('reserveTicketSlot مباشرة: يحترم الحد ويرجع null عند بلوغه', () => {
    expect(db.reserveTicketSlot('guildA', 'u9', 2)).not.toBeNull();
    expect(db.reserveTicketSlot('guildA', 'u9', 2)).not.toBeNull();
    expect(db.reserveTicketSlot('guildA', 'u9', 2)).toBeNull();
    expect(db.reserveTicketSlot('guildA', 'u8')).not.toBeNull(); // الافتراضي 1
    expect(db.reserveTicketSlot('guildA', 'u8')).toBeNull();
  });
});

describe('مفتاح الإعداد TICKET_MAX_OPEN_PER_USER', () => {
  const { CONFIG_MANIFEST } = require('../utils/configManifest');
  const field = CONFIG_MANIFEST.flatMap(g => g.fields.map(f => ({ ...f, group: g.groupKey }))).find(f => f.key === 'TICKET_MAX_OPEN_PER_USER');
  test('مسجّل بمجموعة tickets كعدد صحيح 1-10 والافتراضي الثابت 1', () => {
    expect(field).toMatchObject({ type: 'number', integer: true, min: 1, max: 10, group: 'tickets' });
    expect(require('../utils/config').TICKET_MAX_OPEN_PER_USER).toBe(1);
  });
  test.each(['en', 'ar', 'fr'])('تسمية بملف اللغة %s', (lang) => {
    const loc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'locales', `${lang}.json`), 'utf8'));
    expect(typeof loc['admin.systemConfig.field.TICKET_MAX_OPEN_PER_USER']).toBe('string');
  });
});
