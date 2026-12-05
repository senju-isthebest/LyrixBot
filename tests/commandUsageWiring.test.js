const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('interactionCreate.js — ربط تحليلات استخدام الأوامر بالتنفيذ الفعلي', () => {
  let db, tmpPath, interactionCreate;

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    jest.resetModules();
    interactionCreate = require('../events/interactionCreate');
  });

  afterEach(() => cleanupTestDb(tmpPath));

  function makeInteraction({ commandName, userId, execute }) {
    const replyMock = jest.fn().mockResolvedValue({});
    const followUpMock = jest.fn().mockResolvedValue({});
    return {
      isButton: () => false,
      isStringSelectMenu: () => false,
      isChannelSelectMenu: () => false,
      isModalSubmit: () => false,
      isAutocomplete: () => false,
      isChatInputCommand: () => true,
      guild: { id: 'guildA' },
      guildId: 'guildA',
      channelId: 'chan1',
      commandName,
      user: { id: userId },
      member: { permissions: { has: () => false }, roles: { cache: { some: () => false } } },
      replied: false,
      deferred: false,
      reply: replyMock,
      followUp: followUpMock,
      client: { commands: { get: () => ({ execute }) } },
    };
  }

  test('أمر ناجح: يُسجَّل بالتحليلات بنجاح (success=true) بدون أي رسالة خطأ للمستخدم', async () => {
    const commandExecute = jest.fn().mockResolvedValue(undefined);
    const interaction = makeInteraction({ commandName: 'help', userId: 'user-success-1', execute: commandExecute });

    await interactionCreate.execute(interaction, interaction.client);

    expect(commandExecute).toHaveBeenCalledTimes(1);
    expect(interaction.reply).not.toHaveBeenCalled(); // ما فيه رسالة خطأ

    const stats = db.getCommandUsageStats('guildA', 30);
    const helpStats = stats.find((s) => s.command_name === 'help');
    expect(helpStats.uses).toBe(1);
    expect(helpStats.errors).toBe(0);
  });

  test('أمر يفشل فعلياً: يُسجَّل بالتحليلات (success=false) + المستخدم يستلم رسالة خطأ واحدة بالضبط', async () => {
    const commandExecute = jest.fn().mockRejectedValue(new Error('فشل حقيقي بالأمر'));
    const interaction = makeInteraction({ commandName: 'help', userId: 'user-fail-1', execute: commandExecute });

    await interactionCreate.execute(interaction, interaction.client);

    expect(interaction.reply).toHaveBeenCalledTimes(1);
    const errors = db.getRecentCommandErrors('guildA', 10);
    expect(errors).toHaveLength(1);
    expect(errors[0].error_message).toBe('فشل حقيقي بالأمر');
  });

  test('فشل تسجيل التحليلات نفسه (مثلاً قفل قاعدة بيانات) لا يُظهر خطأ كاذب لأمر نجح فعلياً', async () => {
    jest.resetModules();
    jest.doMock('../utils/database', () => {
      const actual = jest.requireActual('../utils/database');
      return { ...actual, recordCommandUsage: () => { throw new Error('DB locked (محاكاة)'); } };
    });
    const freshInteractionCreate = require('../events/interactionCreate');

    const commandExecute = jest.fn().mockResolvedValue(undefined);
    const interaction = makeInteraction({ commandName: 'help', userId: 'user-safe-1', execute: commandExecute });

    await freshInteractionCreate.execute(interaction, interaction.client);

    expect(interaction.reply).not.toHaveBeenCalled();
    expect(interaction.followUp).not.toHaveBeenCalled();

    jest.dontMock('../utils/database');
  });
});
