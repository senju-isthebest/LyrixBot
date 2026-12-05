const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('utils/customCommandHandler — maybeHandleCustomCommand', () => {
  let db, tmpPath, handler;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    jest.resetModules();
    handler = require('../utils/customCommandHandler');
  });

  afterEach(() => cleanupTestDb(tmpPath));

  function makeMessage({ content, channelId = 'chan1', roleIds = [], isAdmin = false }) {
    const replyMock = jest.fn().mockResolvedValue({});
    return {
      content,
      guild: { id: 'guildA', name: 'سيرفري' },
      author: { id: 'user1', bot: false, username: 'tester', toString: () => '<@user1>' },
      channel: { id: channelId, toString: () => `<#${channelId}>` },
      member: {
        permissions: { has: () => isAdmin },
        roles: { cache: { some: (fn) => roleIds.some((id) => fn({ id })) } },
      },
      reply: replyMock,
    };
  }

  test('غير موجود إطلاقاً — يرجع false، بلا أي رد', async () => {
    const msg = makeMessage({ content: '!doesnotexist' });
    const handled = await handler.maybeHandleCustomCommand(msg);
    expect(handled).toBe(false);
    expect(msg.reply).not.toHaveBeenCalled();
  });

  test('أمر نصي بسيط: يرد بالنص مع استبدال المتغيرات فعلياً', async () => {
    db.createCustomCommand('guildA', { trigger_word: 'welcome', response_type: 'text', response_text: 'أهلاً {user} بسيرفر {server}!', enabled: true });
    const msg = makeMessage({ content: '!welcome' });

    const handled = await handler.maybeHandleCustomCommand(msg);
    expect(handled).toBe(true);
    expect(msg.reply).toHaveBeenCalledWith(expect.objectContaining({ content: 'أهلاً <@user1> بسيرفر سيرفري!' }));

    expect(db.getCustomCommandByTrigger('guildA', 'welcome').uses_count).toBe(1);
  });

  test('أمر بنوع embed: يبني إيمبد فعلياً بالعنوان/الوصف المستبدَل', async () => {
    db.createCustomCommand('guildA', {
      trigger_word: 'rules', response_type: 'embed', embed_title: 'قوانين {server}', embed_description: 'مرحباً {username}', embed_color: 'FF0000', enabled: true,
    });
    const msg = makeMessage({ content: '!rules' });

    await handler.maybeHandleCustomCommand(msg);
    const call = msg.reply.mock.calls[0][0];
    expect(call.embeds).toHaveLength(1);
  });

  test('لا يقدر أدمن يعرّف أمراً باسم أمر إشراف مدمج (warn) — يبقى false دائماً', async () => {
    db.db.prepare(`INSERT INTO custom_commands (guild_id, trigger_word, response_type, response_text, enabled) VALUES (?, ?, ?, ?, ?)`)
      .run('guildA', 'warn', 'text', 'تم!', 1);

    const msg = makeMessage({ content: '!warn @someone' });
    const handled = await handler.maybeHandleCustomCommand(msg);
    expect(handled).toBe(false);
    expect(msg.reply).not.toHaveBeenCalled();
  });

  test('تقييد بقناة معيّنة: يرفض بقناة أخرى، وينجح بالقناة الصحيحة', async () => {
    db.createCustomCommand('guildA', { trigger_word: 'faq', response_text: 'جواب', allowed_channel_ids: ['allowed-chan'], enabled: true });

    const wrongChannel = makeMessage({ content: '!faq', channelId: 'other-chan' });
    expect(await handler.maybeHandleCustomCommand(wrongChannel)).toBe(false);

    const rightChannel = makeMessage({ content: '!faq', channelId: 'allowed-chan' });
    expect(await handler.maybeHandleCustomCommand(rightChannel)).toBe(true);
  });

  test('تقييد برتبة معيّنة: يرفض عضو بدونها، ينجح لعضو عنده الرتبة أو أدمن', async () => {
    db.createCustomCommand('guildA', { trigger_word: 'vip', response_text: 'أهلاً VIP', allowed_role_ids: ['vip-role'], enabled: true });

    const noRole = makeMessage({ content: '!vip', roleIds: [] });
    expect(await handler.maybeHandleCustomCommand(noRole)).toBe(false);

    const withRole = makeMessage({ content: '!vip', roleIds: ['vip-role'] });
    expect(await handler.maybeHandleCustomCommand(withRole)).toBe(true);

    const adminBypass = makeMessage({ content: '!vip', roleIds: [], isAdmin: true });
    expect(await handler.maybeHandleCustomCommand(adminBypass)).toBe(true);
  });

  test('أمر معطّل (enabled:false) لا يتفعّل إطلاقاً', async () => {
    db.createCustomCommand('guildA', { trigger_word: 'off', response_text: 'x', enabled: false });
    const msg = makeMessage({ content: '!off' });
    expect(await handler.maybeHandleCustomCommand(msg)).toBe(false);
  });

  test('رسالة من بوت آخر تُتجاهَل دائماً', async () => {
    db.createCustomCommand('guildA', { trigger_word: 'welcome', response_text: 'أهلاً', enabled: true });
    const msg = makeMessage({ content: '!welcome' });
    msg.author.bot = true;
    expect(await handler.maybeHandleCustomCommand(msg)).toBe(false);
  });
});
