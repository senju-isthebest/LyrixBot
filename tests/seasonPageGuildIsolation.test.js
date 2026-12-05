const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('interactionCreate — season_page_ button', () => {
  let db, tmpPath, handler;
  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    handler = require('../events/interactionCreate');
  });
  afterEach(() => cleanupTestDb(tmpPath));

  const fakeButton = (guildId, customId) => {
    const calls = { reply: [], deferUpdate: 0, editReply: [] };
    return {
      calls,
      interaction: {
        guild: { id: guildId }, guildId, customId,
        user: { id: 'u1' }, member: { id: 'u1' },
        isAutocomplete: () => false, isButton: () => true, isChatInputCommand: () => false,
        isStringSelectMenu: () => false, isModalSubmit: () => false, isChannelSelectMenu: () => false,
        isUserContextMenuCommand: () => false, isMessageContextMenuCommand: () => false, isCommand: () => false,
        reply: async (p) => { calls.reply.push(p); },
        deferUpdate: async () => { calls.deferUpdate += 1; },
        editReply: async (p) => { calls.editReply.push(p); },
      },
    };
  };

  const seedSeason = (guildId, userId, points) => {
    const raw = db.db;
    const seasonId = Number(raw.prepare("INSERT INTO seasons (guild_id, name, status) VALUES (?, 'S1', 'archived')").run(guildId).lastInsertRowid);
    raw.prepare('INSERT INTO season_archive (season_id, guild_id, user_id, points, message_count, voice_minutes, rank) VALUES (?,?,?,?,0,0,1)').run(seasonId, guildId, userId, points);
    return seasonId;
  };

  test('موسم سيرفر آخر: يُرفض برسالة "غير موجود" ولا يُعرض أي بيانات', async () => {
    const otherSeason = seedSeason('guildB', 'secretUser', 4242);
    const { interaction, calls } = fakeButton('guildA', `season_page_${otherSeason}_0`);
    await handler.execute(interaction, { commands: new Map() });
    expect(calls.reply).toHaveLength(1);
    expect(calls.reply[0].ephemeral).toBe(true);
    expect(calls.deferUpdate).toBe(0);
    expect(calls.editReply).toHaveLength(0);
    expect(JSON.stringify(calls)).not.toContain('secretUser');
  });

  test('موسم نفس السيرفر: يعمل ويعرض الصفحة', async () => {
    const own = seedSeason('guildA', 'ownUser', 10);
    const { interaction, calls } = fakeButton('guildA', `season_page_${own}_0`);
    await handler.execute(interaction, { commands: new Map() });
    expect(calls.deferUpdate).toBe(1);
    expect(calls.editReply).toHaveLength(1);
    expect(JSON.stringify(calls.editReply[0])).toContain('ownUser');
  });
});
