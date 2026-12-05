const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

function chainable() {
  const proxy = new Proxy(function () {}, { get: (t, p) => (p === 'then' ? undefined : () => proxy) });
  return proxy;
}
const discordStub = () => new Proxy({}, { get: () => function Builder() { return chainable(); } });

describe('utils/database.js removeReactionRole — طبقة قاعدة البيانات', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('نفس message_id+emoji من سيرفر مختلف لا يُحذف', () => {
    db.addReactionRole('guild-A', 'c1', 'msg-1', '🎉', 'role-1');
    expect(db.removeReactionRole('msg-1', '🎉', 'guild-B')).toBe(false);
    expect(db.getAllReactionRoles('guild-A')).toHaveLength(1);
  });
  test('نفس السيرفر: يُحذف كالسابق (سلوك موجود)', () => {
    db.addReactionRole('guild-A', 'c1', 'msg-1', '🎉', 'role-1');
    expect(db.removeReactionRole('msg-1', '🎉', 'guild-A')).toBe(true);
    expect(db.getAllReactionRoles('guild-A')).toHaveLength(0);
  });
});

describe('/reaction-roles remove — الأمر الحقيقي لا يحذف ربط سيرفر آخر', () => {
  let db, tmpPath, cmd;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    jest.doMock('discord.js', discordStub);
    jest.doMock('../utils/guildBranding', () => ({ applyGuildBranding: () => {} }));
    jest.doMock('../utils/checkAdminUser', () => ({ checkAllowedAdmin: async () => true }));
    cmd = require('../commands/reaction-roles');
  });
  afterEach(() => cleanupTestDb(tmpPath));

  function makeInteraction(guildId, sub, opts = {}) {
    return {
      guildId, guild: { id: guildId },
      options: { getSubcommand: () => sub, getString: (k) => opts[k] },
      reply: jest.fn(async () => {}),
    };
  }

  test('أدمن سيرفر B يعرف message_id/emoji سيرفر A → "ما لقيت"، والربط يبقى موجوداً', async () => {
    db.addReactionRole('guild-A', 'c1', 'msg-1', '🎉', 'role-1');
    const i = makeInteraction('guild-B', 'remove', { message_id: 'msg-1', emoji: '🎉' });
    await cmd.execute(i);
    expect(i.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('ما لقيت') }));
    expect(db.getAllReactionRoles('guild-A')).toHaveLength(1);
  });

  test('الاستخدام الشرعي محفوظ: نفس السيرفر يحذف بنجاح', async () => {
    db.addReactionRole('guild-A', 'c1', 'msg-1', '🎉', 'role-1');
    const i = makeInteraction('guild-A', 'remove', { message_id: 'msg-1', emoji: '🎉' });
    await cmd.execute(i);
    expect(i.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('تم إزالة') }));
    expect(db.getAllReactionRoles('guild-A')).toHaveLength(0);
  });
});
