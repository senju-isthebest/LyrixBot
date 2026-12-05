const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');
const { createFakeRouter, invoke } = require('./helpers/fakeRouter');

function chainable() {
  const proxy = new Proxy(function () {}, { get: (t, p) => (p === 'then' ? undefined : () => proxy) });
  return proxy;
}
const discordStub = () => new Proxy({}, { get: (_, name) => (name === 'ButtonStyle' ? { Primary: 1, Secondary: 2, Success: 3, Danger: 4, Link: 5 } : function Builder() { return chainable(); }) });

describe('panelHandler — الزر يعمل فقط بالسيرفر الذي تخصّه لوحته', () => {
  let db, tmpPath, handlePanelButton;
  const ROLE = '900000000000000001';

  beforeEach(() => {
    ({ db, tmpPath } = freshTestDb());
    jest.doMock('discord.js', discordStub);
    jest.doMock('../utils/guildBranding', () => ({ applyGuildBranding: () => {} }));
    ({ handlePanelButton } = require('../utils/panelHandler'));
  });
  afterEach(() => cleanupTestDb(tmpPath));

  function makePanelWithButton(guildId, actionType) {
    const panelId = db.createPanel(guildId, 'p', 'owner');
    db.addPanelButton(panelId, { label: 'x', style: 'Primary', actionType, actionValue: ROLE, position: 0 });
    return db.getPanelButtons(panelId)[0].id;
  }
  function click(guildId, buttonId, hasRole = false) {
    const role = { id: ROLE, name: 'Admin-ish' };
    const member = { roles: { cache: { has: () => hasRole }, add: jest.fn(async () => {}), remove: jest.fn(async () => {}) } };
    const interaction = {
      customId: `panelbtn_${buttonId}`, guildId, member,
      guild: { id: guildId, roles: { cache: { get: (id) => (id === ROLE ? role : undefined) } } },
      reply: jest.fn(async () => {}),
    };
    return { interaction, member };
  }

  test.each(['add_role', 'toggle_role'])('%s: زر لوحة سيرفر B مضغوط بسيرفر A → لا تُمنح أي رتبة', async (type) => {
    const buttonId = makePanelWithButton('guild-B', type);
    const { interaction, member } = click('guild-A', buttonId);
    await handlePanelButton(interaction);
    expect(member.roles.add).not.toHaveBeenCalled();
    expect(interaction.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('لم يعد صالحاً') }));
  });

  test('remove_role عبر السيرفرات مرفوض أيضاً (لا نزع رتب بسيرفر آخر)', async () => {
    const buttonId = makePanelWithButton('guild-B', 'remove_role');
    const { interaction, member } = click('guild-A', buttonId, true);
    await handlePanelButton(interaction);
    expect(member.roles.remove).not.toHaveBeenCalled();
  });

  test.each(['add_role', 'toggle_role'])('الاستخدام الشرعي محفوظ: %s بسيرفر صاحب اللوحة يمنح الرتبة', async (type) => {
    const buttonId = makePanelWithButton('guild-A', type);
    const { interaction, member } = click('guild-A', buttonId);
    await handlePanelButton(interaction);
    expect(member.roles.add).toHaveBeenCalledTimes(1);
  });

  test('لوحة محذوفة (زر يتيم): يُرفض بأمان بدل رمي استثناء', async () => {
    const buttonId = makePanelWithButton('guild-A', 'add_role');
    const panelId = db.getPanelButton(buttonId).panel_id;
    db.deletePanel(panelId, 'guild-A');
    const { interaction, member } = click('guild-A', buttonId);
    await handlePanelButton(interaction); // لا يرمي
    expect(member.roles.add).not.toHaveBeenCalled();
  });
});

describe('dashboard /admin/panels/:id/send — لا نشر لقناة ليست بالسيرفر النشط', () => {
  let db, tmpPath, router, flashes, discordApi;
  const setup = (channels) => {
    ({ db, tmpPath } = freshTestDb());
    router = createFakeRouter(); flashes = [];
    discordApi = {
      getGuildChannels: jest.fn(async () => { if (channels instanceof Error) throw channels; return channels; }),
      sendChannelMessage: jest.fn(async () => ({ id: 'msg-1' })),
      editChannelMessage: jest.fn(async () => ({})),
    };
    require('../dashboard/routes/admin/panels')(router, { db, discordApi, setFlash: (r, t, m) => flashes.push([t, m]) });
  };
  afterEach(() => cleanupTestDb(tmpPath));

  const mkPanel = (guild, channelId, messageId = null) => {
    const id = db.createPanel(guild, 'p', 'owner');
    db.updatePanel(id, { title: 'T', description: 'D', channel_id: channelId, ...(messageId ? { message_id: messageId } : {}) });
    return id;
  };

  test('قناة من سيرفر آخر: لا إرسال ولا تعديل رسالة، ولا يُحفظ message_id', async () => {
    setup([{ id: 'own-1' }]);
    const id = mkPanel('guild-B', 'victim-channel-in-A');
    const { res } = await invoke(router, 'POST /admin/panels/:id/send', { guildId: 'guild-B', params: { id: String(id) } });
    expect(discordApi.getGuildChannels).toHaveBeenCalledWith('guild-B');
    expect(discordApi.sendChannelMessage).not.toHaveBeenCalled();
    expect(discordApi.editChannelMessage).not.toHaveBeenCalled();
    expect(db.getPanel(id).message_id).toBeFalsy();
    expect(flashes[0][0]).toBe('error');
    expect(res.redirectedTo).toBe(`/admin/panels/${id}`);
  });

  test('تحديث لوحة منشورة (message_id موجود) لقناة أجنبية مرفوض أيضاً', async () => {
    setup([{ id: 'own-1' }]);
    const id = mkPanel('guild-B', 'victim-channel-in-A', 'victim-msg');
    await invoke(router, 'POST /admin/panels/:id/send', { guildId: 'guild-B', params: { id: String(id) } });
    expect(discordApi.editChannelMessage).not.toHaveBeenCalled();
  });

  test('قناة من قنوات السيرفر: يُرسل ويُحفظ message_id (السلوك الأصلي)', async () => {
    setup([{ id: 'own-1' }]);
    const id = mkPanel('guild-B', 'own-1');
    await invoke(router, 'POST /admin/panels/:id/send', { guildId: 'guild-B', params: { id: String(id) } });
    expect(discordApi.sendChannelMessage).toHaveBeenCalledTimes(1);
    expect(discordApi.sendChannelMessage.mock.calls[0][0]).toBe('own-1');
    expect(db.getPanel(id).message_id).toBe('msg-1');
    expect(flashes[0][0]).toBe('success');
  });

  test('فشل جلب قنوات السيرفر → لا إرسال (fail-closed) ورسالة خطأ برمز مرجعي', async () => {
    setup(new Error('Discord 500'));
    const id = mkPanel('guild-B', 'own-1');
    await invoke(router, 'POST /admin/panels/:id/send', { guildId: 'guild-B', params: { id: String(id) } });
    expect(discordApi.sendChannelMessage).not.toHaveBeenCalled();
    expect(flashes[0][1]).toMatch(/errors\.500\.errorId: [0-9a-f]{8}/);
  });
});
