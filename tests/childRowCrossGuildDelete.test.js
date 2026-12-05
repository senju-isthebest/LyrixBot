const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('حذف الصفوف التابعة لا يعبر حدود السيرفر', () => {
  let db, tmpPath;
  beforeEach(() => { ({ db, tmpPath } = freshTestDb()); });
  afterEach(() => cleanupTestDb(tmpPath));

  test('deleteSuggestion من سيرفر آخر: يرجع false وأصوات الاقتراح تبقى كاملة', () => {
    const id = db.createSuggestion('guildB', 'u1', 'اقتراح سيرفر B');
    db.voteSuggestion(id, 'v1', 'up');
    db.voteSuggestion(id, 'v2', 'down');

    expect(db.deleteSuggestion(id, 'guildA')).toBe(false);

    expect(db.getSuggestion(id, 'guildB')).toBeTruthy();
    expect(db.getSuggestionVoteCounts(id)).toEqual(expect.objectContaining({ up: 1, down: 1 }));
  });

  test('deleteSuggestion من السيرفر المالك: يحذف الاقتراح وأصواته', () => {
    const id = db.createSuggestion('guildB', 'u1', 'x');
    db.voteSuggestion(id, 'v1', 'up');
    expect(db.deleteSuggestion(id, 'guildB')).toBe(true);
    expect(db.getSuggestion(id, 'guildB')).toBeFalsy();
    expect(db.getSuggestionVoteCounts(id)).toEqual(expect.objectContaining({ up: 0, down: 0 }));
  });

  test('deletePanel من سيرفر آخر: يرجع false واللوحة وأزرارها تبقى', () => {
    const panelId = db.createPanel('guildB', 'لوحة B', 'admin');
    db.addPanelButton(panelId, { label: 'زر', emoji: null, style: 'Primary', actionType: 'open_ticket', actionValue: '', position: 0 });

    expect(db.deletePanel(panelId, 'guildA')).toBe(false);

    expect(db.getPanel(panelId).guild_id).toBe('guildB');
    expect(db.getPanelButtons(panelId)).toHaveLength(1);
  });

  test('deletePanel من السيرفر المالك: يحذف اللوحة وأزرارها', () => {
    const panelId = db.createPanel('guildB', 'لوحة B', 'admin');
    db.addPanelButton(panelId, { label: 'زر', emoji: null, style: 'Primary', actionType: 'open_ticket', actionValue: '', position: 0 });
    expect(db.deletePanel(panelId, 'guildB')).toBe(true);
    expect(db.getPanel(panelId)).toBeFalsy();
    expect(db.getPanelButtons(panelId)).toHaveLength(0);
  });
});
