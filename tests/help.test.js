const { PermissionFlagsBits, PermissionsBitField } = require('discord.js');
const help = require('../commands/help');

const cmd = (name, desc = 'd', perms = null) => ({ data: { name, description: desc, default_member_permissions: perms } });
const member = (flags = []) => ({ permissions: new PermissionsBitField(flags) });
const settings = (disabled = []) => (name) => ({ enabled: !disabled.includes(name) });
const names = (h) => h.fields.flatMap(f => f.value.split('\n')).map(l => l.match(/`\/([^`]+)`/)?.[1]);

describe('/help', () => {
  const commands = [cmd('points'), cmd('addpoints', 'x', String(PermissionFlagsBits.ManageGuild)), cmd('settings', 's', String(PermissionFlagsBits.Administrator)), cmd('help'), cmd('custom-one')];

  test('عضو عادي لا يرى أوامر تتطلب صلاحية لا يملكها', () => {
    const h = help._buildHelp({ commands, member: member(), guildId: 'g', locale: 'en-US', getSettings: settings() });
    expect(names(h).sort()).toEqual(['custom-one', 'help', 'points']);
  });
  test('من يملك الصلاحية يراها؛ الأدمن يرى الكل', () => {
    const mod = help._buildHelp({ commands, member: member([PermissionFlagsBits.ManageGuild]), guildId: 'g', locale: 'en', getSettings: settings() });
    expect(names(mod)).toContain('addpoints'); expect(names(mod)).not.toContain('settings');
    const adm = help._buildHelp({ commands, member: member([PermissionFlagsBits.Administrator]), guildId: 'g', locale: 'en', getSettings: settings() });
    expect(names(adm)).toEqual(expect.arrayContaining(['points', 'addpoints', 'settings', 'help', 'custom-one']));
  });
  test('المعطَّل من اللوحة: مخفي عن العضو، ظاهر بـ 🔒 للأدمن', () => {
    const u = help._buildHelp({ commands, member: member(), guildId: 'g', locale: 'en', getSettings: settings(['points']) });
    expect(names(u)).not.toContain('points');
    const a = help._buildHelp({ commands, member: member([PermissionFlagsBits.Administrator]), guildId: 'g', locale: 'en', getSettings: settings(['points']) });
    expect(a.fields.flatMap(f => f.value.split('\n')).find(l => l.includes('/points'))).toContain('🔒');
  });
  test('اللغات: ar/fr/en، وغير المعروف ⇒ العربية (السلوك التاريخي)', () => {
    const t = (l) => help._buildHelp({ commands, member: member(), guildId: 'g', locale: l, getSettings: settings() }).title;
    expect(t('ar')).toContain('قائمة'); expect(t('fr')).toContain('Liste'); expect(t('en-GB')).toContain('Command list'); expect(t('ja')).toContain('قائمة'); expect(t(undefined)).toContain('قائمة');
  });
  test('عدد كبير من الأوامر: كل حقل ≤ 1024 حرفاً و≤ 25 حقلاً (كان يكسر الرد)', () => {
    const many = Array.from({ length: 120 }, (_, i) => cmd(`cmd-${String(i).padStart(3, '0')}`, 'وصف طويل نسبياً لاختبار الحدود '.repeat(2)));
    const h = help._buildHelp({ commands: many, member: member([PermissionFlagsBits.Administrator]), guildId: 'g', locale: 'en', getSettings: settings() });
    expect(h.fields.length).toBeLessThanOrEqual(25);
    for (const f of h.fields) { expect(f.value.length).toBeLessThanOrEqual(1024); expect(f.name.length).toBeLessThanOrEqual(256); }
  });
  test('لا أوامر متاحة ⇒ رسالة فارغة بلغة المستخدم', () => {
    const h = help._buildHelp({ commands: [cmd('settings', 's', String(PermissionFlagsBits.Administrator))], member: member(), guildId: 'g', locale: 'fr', getSettings: settings() });
    expect(h.fields).toEqual([]); expect(h.empty).toContain('Aucune');
  });
  test('صلاحية تالفة بالتسجيل ⇒ تُخفى (فشل آمن)', () => {
    const h = help._buildHelp({ commands: [cmd('weird', 'w', 'not-a-number')], member: member(), guildId: 'g', locale: 'en', getSettings: settings() });
    expect(h.fields).toEqual([]);
  });
});
