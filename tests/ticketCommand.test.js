const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

const BOT = 'bot1';

describe('/ticket', () => {
  let db, tmpPath, cfg, command;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    cfg = require('../utils/configResolver'); command = require('../commands/ticket');
    cfg.setConfig('guildA', 'TICKET_STAFF_ROLE_ID', 'staffRole');
    cfg.setConfig('guildA', 'TICKET_CATEGORY_ID', 'cat1');
  });
  afterEach(() => cleanupTestDb(tmpPath));

  const ticket = (o = {}) => Number(db.db.prepare("INSERT INTO tickets (guild_id, channel_id, user_id, status, closed_at) VALUES (?, ?, ?, ?, ?)")
    .run(o.guild || 'guildA', o.channel ?? 'c1', o.user || 'owner1', o.status || 'open', o.status === 'closed' ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null).lastInsertRowid);
  const row = (id) => db.db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);

  function interaction({ sub, level, member, id, staff = true, channelId = 'c1', guildId = 'guildA', members = ['owner1', 'other', 'target'] } = {}) {
    const replies = [];
    const overwrites = { edit: jest.fn(async () => {}), delete: jest.fn(async () => {}) };
    const created = [];
    const target = member ? { id: member, bot: !!member.startsWith?.('bot_'), toString: () => `<@${member}>` } : null;
    const memberMap = new Set(members);
    return {
      replies, overwrites, created,
      i: {
        guildId, channelId, user: { id: 'staff1', toString: () => '<@staff1>' },
        client: { user: { id: BOT } },
        member: { id: 'staff1', permissions: { has: () => false }, roles: { cache: { has: (r) => staff && r === 'staffRole' } }, guild: { id: guildId } },
        channel: { id: channelId, permissionOverwrites: overwrites },
        guild: {
          id: guildId, name: 'G',
          channels: { cache: new Map([['cat1', { id: 'cat1' }]]), create: async (o) => { const ch = { id: `new${created.length + 1}`, send: jest.fn(async () => {}), toString() { return `<#${this.id}>`; }, opts: o }; created.push(ch); return ch; } },
          members: { fetch: async (uid) => { if (!memberMap.has(uid)) throw new Error('Unknown'); return { id: uid, user: { id: uid, username: uid } }; } },
        },
        options: { getSubcommand: () => sub, getString: () => level, getUser: () => target, getInteger: () => id },
        reply: async (m) => { replies.push(m); }, deferReply: async () => {}, editReply: async (m) => { replies.push(m); },
      },
    };
  }

  test('الأمر يعرّف الأوامر الفرعية الأربعة وأولويات الاختيار', () => {
    const json = command.data.toJSON();
    expect(json.options.map(o => o.name)).toEqual(['priority', 'add', 'remove', 'reopen']);
    expect(json.options[0].options[0].choices.map(c => c.value)).toEqual(['low', 'normal', 'high', 'urgent']);
    expect(json.dm_permission).toBe(false);
  });

  describe('الصلاحيات والسياق', () => {
    test.each(['priority', 'add', 'remove'])('%s خارج روم تذكرة: رفض مخفي', async (sub) => {
      const t = interaction({ sub, level: 'high', member: 'target', channelId: 'notATicket' });
      await command.execute(t.i);
      expect(t.replies[0]).toMatchObject({ ephemeral: true });
      expect(t.replies[0].content).toMatch(/داخل روم تذكرة/);
    });
    test.each(['priority', 'add', 'remove'])('%s من غير طاقم: رفض', async (sub) => {
      const id = ticket();
      const t = interaction({ sub, level: 'high', member: 'target', staff: false });
      await command.execute(t.i);
      expect(t.replies[0].content).toMatch(/لطاقم التذاكر/);
      expect(row(id).priority).toBe('normal');
      expect(t.overwrites.edit).not.toHaveBeenCalled();
      expect(t.overwrites.delete).not.toHaveBeenCalled();
    });
    test('تذكرة سيرفر آخر بنفس القناة لا تُعامَل كتذكرة هذا السيرفر', async () => {
      ticket({ guild: 'guildB', channel: 'c1' });
      const t = interaction({ sub: 'priority', level: 'high' });
      await command.execute(t.i);
      expect(t.replies[0].content).toMatch(/داخل روم تذكرة/);
    });
    test('تذكرة مغلقة: رفض', async () => {
      const id = ticket({ status: 'closed' });
      const t = interaction({ sub: 'priority', level: 'urgent' });
      await command.execute(t.i);
      expect(t.replies[0].content).toMatch(/مغلقة/);
      expect(row(id).priority).toBe('normal');
    });
    test('رتبة قسم التذكرة تكفي لموظف القسم (لتذكرة قسمه)', async () => {
      const dept = db.addTicketDepartment('guildA', 'D', null, null, 'deptRole');
      const id = ticket();
      db.db.prepare('UPDATE tickets SET department_id = ? WHERE id = ?').run(dept, id);
      const t = interaction({ sub: 'priority', level: 'high', staff: false });
      t.i.member.roles.cache.has = (r) => r === 'deptRole';
      await command.execute(t.i);
      expect(row(id).priority).toBe('high');
    });
  });

  describe('priority', () => {
    test('يضبط الأولوية ويعلن بالقناة', async () => {
      const id = ticket();
      const t = interaction({ sub: 'priority', level: 'urgent' });
      await command.execute(t.i);
      expect(row(id).priority).toBe('urgent');
      expect(t.replies[0].content).toMatch(/عاجلة/);
      expect(t.replies[0].ephemeral).toBeFalsy();
    });
  });

  describe('add / remove', () => {
    test('add: يمنح العضو صلاحيات الرؤية والكتابة فقط', async () => {
      ticket();
      const t = interaction({ sub: 'add', member: 'other' });
      await command.execute(t.i);
      expect(t.overwrites.edit).toHaveBeenCalledWith('other', { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
    });
    test('add: بوت أو غير موجود بالسيرفر = رفض بلا تعديل', async () => {
      ticket();
      const bot = interaction({ sub: 'add', member: 'bot_x' });
      await command.execute(bot.i);
      const gone = interaction({ sub: 'add', member: 'stranger' });
      await command.execute(gone.i);
      expect(bot.overwrites.edit).not.toHaveBeenCalled();
      expect(gone.overwrites.edit).not.toHaveBeenCalled();
      expect(bot.replies[0].content).toMatch(/بوت/);
      expect(gone.replies[0].content).toMatch(/ليس بالسيرفر/);
    });
    test('remove: يحذف overwrite العضو؛ لا يزيل صاحب التذكرة ولا البوت', async () => {
      ticket({ user: 'owner1' });
      const ok = interaction({ sub: 'remove', member: 'other' });
      await command.execute(ok.i);
      expect(ok.overwrites.delete).toHaveBeenCalledWith('other');
      const owner = interaction({ sub: 'remove', member: 'owner1' });
      await command.execute(owner.i);
      const bot = interaction({ sub: 'remove', member: BOT });
      await command.execute(bot.i);
      expect(owner.overwrites.delete).not.toHaveBeenCalled();
      expect(bot.overwrites.delete).not.toHaveBeenCalled();
    });
  });

  describe('reopen', () => {
    test('نجاح: روم جديد ورد يذكره', async () => {
      const id = ticket({ status: 'closed', channel: 'old' });
      const t = interaction({ sub: 'reopen', id });
      await command.execute(t.i);
      expect(t.created).toHaveLength(1);
      expect(row(id)).toMatchObject({ status: 'open', channel_id: 'new1' });
      expect(t.replies.at(-1).content).toMatch(/أُعيد فتح التذكرة/);
    });
    test('تذكرة سيرفر آخر = "غير موجودة" بلا أي تغيير', async () => {
      const id = ticket({ guild: 'guildB', status: 'closed', channel: 'old' });
      const t = interaction({ sub: 'reopen', id });
      await command.execute(t.i);
      expect(t.replies[0].content).toMatch(/ما لقيت/);
      expect(t.created).toHaveLength(0);
      expect(row(id).status).toBe('closed');
    });
    test('غير طاقم يسأل عن تذكرة سيرفر آخر: "غير موجودة" لا "للطاقم فقط" (لا نكشف وجود تذاكر سيرفرات أخرى)', async () => {
      const id = ticket({ guild: 'guildB', status: 'closed', channel: 'old' });
      const t = interaction({ sub: 'reopen', id, staff: false });
      await command.execute(t.i);
      expect(t.replies[0].content).toMatch(/ما لقيت/);
      expect(t.replies[0].content).not.toMatch(/لطاقم/);
    });
    test('من غير طاقم: رفض بلا تغيير', async () => {
      const id = ticket({ status: 'closed', channel: 'old' });
      const t = interaction({ sub: 'reopen', id, staff: false });
      await command.execute(t.i);
      expect(t.replies[0].content).toMatch(/لطاقم التذاكر/);
      expect(row(id).status).toBe('closed');
    });
    test('رسائل الأسباب: معطّلة، خارج النافذة، تذكرة غير مغلقة', async () => {
      const open = ticket({ channel: 'o' });
      const a = interaction({ sub: 'reopen', id: open }); await command.execute(a.i);
      expect(a.replies.at(-1).content).toMatch(/ليست مغلقة/);
      cfg.setConfig('guildA', 'TICKET_REOPEN_DAYS', 0);
      const closed = ticket({ status: 'closed', channel: 'old', user: 'other' });
      const b = interaction({ sub: 'reopen', id: closed }); await command.execute(b.i);
      expect(b.replies.at(-1).content).toMatch(/معطّلة/);
    });
  });
});

describe('تسجيل أمر /ticket', () => {
  test('محمّل ضمن ملفات الأوامر (deploy-commands يلتقطه من commands/)', () => {
    const cmd = require('../commands/ticket');
    expect(cmd.data.name).toBe('ticket');
    expect(typeof cmd.execute).toBe('function');
  });
});
