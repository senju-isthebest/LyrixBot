const fs = require('fs');
const path = require('path');
const { Routes } = require('discord.js');
const { collectCommandData, deployGlobalOnly } = require('../utils/commandRegistry');

const CID = '999';
function fakeRest(guildCmds = {}, guilds = [{ id: 'g1' }, { id: 'g2' }]) {
  const calls = [];
  return {
    calls,
    put: jest.fn(async (route, opts) => { calls.push(['PUT', route, opts.body.length]); return []; }),
    get: jest.fn(async (route) => { calls.push(['GET', route]); if (route === Routes.userGuilds()) return guilds; const id = route.split('/').slice(-2)[0]; return guildCmds[id] || []; }),
  };
}

describe('collectCommandData', () => {
  const cmds = collectCommandData(path.join(__dirname, '../commands'));
  test('كل أوامر المشروع تُجمع، وكل واحد سياق سيرفر فقط وتثبيت سيرفر', () => {
    expect(cmds.length).toBeGreaterThan(50);
    for (const c of cmds) { expect(c.contexts).toEqual([0]); expect(c.integration_types).toEqual([0]); expect(c.dm_permission).toBeUndefined(); }
    expect(new Set(cmds.map(c => c.name)).size).toBe(cmds.length);
  });
});

describe('deployGlobalOnly', () => {
  test('يضع الأوامر عالمياً ولا يضع أبداً قائمة غير فارغة لسيرفر', async () => {
    const rest = fakeRest();
    await deployGlobalOnly({ rest, Routes, clientId: CID, commands: [{ name: 'a' }, { name: 'b' }] });
    const puts = rest.calls.filter(c => c[0] === 'PUT');
    expect(puts[0]).toEqual(['PUT', Routes.applicationCommands(CID), 2]);
    for (const p of puts.slice(1)) { expect(p[1]).toContain('/guilds/'); expect(p[2]).toBe(0); }
  });
  test('ينظّف أوامر السيرفرات القديمة فقط حيث توجد، ويشمل GUILD_ID الصريح', async () => {
    const rest = fakeRest({ g1: [{ id: 'x' }], g2: [], legacy: [{ id: 'y' }] });
    const r = await deployGlobalOnly({ rest, Routes, clientId: CID, commands: [{ name: 'a' }], extraGuildIds: ['legacy', undefined, 'g1'] });
    expect(r.cleanedGuilds.sort()).toEqual(['g1', 'legacy']);
    expect(rest.calls.filter(c => c[0] === 'PUT' && c[1].includes('/guilds/')).length).toBe(2);
  });
  test('فشل تنظيف سيرفر واحد لا يوقف الباقي ولا يلغي التسجيل العالمي', async () => {
    const rest = fakeRest({ g2: [{ id: 'z' }] });
    rest.get.mockImplementation(async (route) => { if (route === Routes.userGuilds()) return [{ id: 'g1' }, { id: 'g2' }]; if (route.includes('/g1/')) throw new Error('403'); return [{ id: 'z' }]; });
    const r = await deployGlobalOnly({ rest, Routes, clientId: CID, commands: [{ name: 'a' }] });
    expect(r.cleanedGuilds).toEqual(['g2']);
    expect(r.registered).toBe(1);
  });
  test('تعذّر جلب قائمة السيرفرات: يسجّل عالمياً وينظّف المعرّفات الصريحة فقط', async () => {
    const rest = fakeRest({ legacy: [{ id: 'y' }] });
    rest.get.mockImplementation(async (route) => { if (route === Routes.userGuilds()) throw new Error('down'); return [{ id: 'y' }]; });
    const r = await deployGlobalOnly({ rest, Routes, clientId: CID, commands: [{ name: 'a' }], extraGuildIds: ['legacy'] });
    expect(r.cleanedGuilds).toEqual(['legacy']);
  });
});

describe('لا تسجيل خاص بسيرفر بأي مكان بالكود', () => {
  test('لا استدعاء Routes.applicationGuildCommands بالتسجيل (إلا التنظيف المفرَّغ بـ commandRegistry)', () => {
    const root = path.join(__dirname, '..');
    const offenders = [];
    (function walk(d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (['node_modules', 'tests', '.git'].includes(e.name)) continue;
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f);
        else if (e.name.endsWith('.js') && /applicationGuildCommands|guild\.commands\.(set|create)|guilds\.cache.*commands\.(set|create)/.test(fs.readFileSync(f, 'utf8'))) offenders.push(path.relative(root, f).split(path.sep).join('/'));
      }
    })(root);
    expect(offenders).toEqual(['utils/commandRegistry.js']);
  });
  test('deploy-commands.js يستخدم deployGlobalOnly؛ ومعالج التفاعل يرفض الرسائل الخاصة', () => {
    const d = fs.readFileSync(path.join(__dirname, '../deploy-commands.js'), 'utf8');
    expect(d).toContain('deployGlobalOnly');
    expect(d).not.toContain('applicationGuildCommands');
    const i = fs.readFileSync(path.join(__dirname, '../events/interactionCreate.js'), 'utf8');
    expect(i).toMatch(/if \(!interaction\.guild\) \{[\s\S]{0,300}يعمل داخل السيرفرات فقط/);
  });
});
