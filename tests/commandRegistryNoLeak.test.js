const fs = require('fs');
const os = require('os');
const path = require('path');
const { collectCommandData } = require('../utils/commandRegistry');

test('collectCommandData: تعديل نتيجة استدعاء لا يظهر في استدعاء لاحق (أمر بـ choices)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyrix-cmd-'));
  const sb = require.resolve('discord.js');
  fs.writeFileSync(path.join(dir, 'x.js'), `const { SlashCommandBuilder } = require(${JSON.stringify(sb)});
module.exports = { data: new SlashCommandBuilder().setName('x').setDescription('d')
  .addStringOption(o => o.setName('o').setDescription('d').addChoices({ name: 'A', value: 'a' })) };`);
  try {
    const first = collectCommandData(dir, () => {}, { localize: false });
    first[0].options[0].choices[0].name_localizations = { fr: 'LEAK' };
    first[0].options[0].choices[0].name = 'MUTATED';
    const second = collectCommandData(dir, () => {}, { localize: false });
    expect(second[0].options[0].choices[0]).toEqual({ name: 'A', value: 'a' });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
