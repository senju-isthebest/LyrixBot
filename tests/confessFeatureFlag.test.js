const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('commands/confess — بوابة مفتاح الميزة (feature flag)', () => {
  let db, tmpPath, confessCommand;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    jest.resetModules();
    confessCommand = require('../commands/confess');
  });

  afterEach(() => cleanupTestDb(tmpPath));

  function makeInteraction(guildId, message) {
    const replyMock = jest.fn().mockResolvedValue({});
    return {
      guild: { id: guildId, channels: { cache: new Map() } },
      user: { id: 'user1' },
      options: { getString: () => message },
      reply: replyMock,
    };
  }

  test('الميزة معطّلة صراحة — يرفض برسالة واضحة، ولا يحاول ينشر أي شيء', async () => {
    db.setFeatureFlag('guildA', 'confessions', false);
    const interaction = makeInteraction('guildA', 'اعتراف تجريبي');

    await confessCommand.execute(interaction);

    expect(interaction.reply).toHaveBeenCalledTimes(1);
    const replyArg = interaction.reply.mock.calls[0][0];
    expect(replyArg.ephemeral).toBe(true);
    expect(replyArg.content).toContain('معطّل مؤقتاً');
  });

  test('الميزة مفعّلة (افتراضياً) لكن نظام الاعترافات نفسه غير مُعَدّ — رسالة مختلفة (غير مُفعّل، لا "معطّل مؤقتاً")', async () => {
    const interaction = makeInteraction('guildB', 'اعتراف آخر');

    await confessCommand.execute(interaction);

    expect(interaction.reply).toHaveBeenCalledTimes(1);
    const replyArg = interaction.reply.mock.calls[0][0];
    expect(replyArg.content).toContain('غير مُفعّل');
    expect(replyArg.content).not.toContain('معطّل مؤقتاً'); // رسالة مختلفة عن حالة الفلاغ
  });
});
