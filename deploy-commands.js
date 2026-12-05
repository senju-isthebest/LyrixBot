'use strict';

const { REST, Routes } = require('discord.js');
const path = require('path');
const fs = require('fs');

require('dotenv').config();

const {
  collectCommandData,
  deployGlobalOnly
} = require('./utils/commandRegistry');

async function main() {
  // جمع جميع أوامر البوت
  const commands = collectCommandData(
    path.join(__dirname, 'commands'),
    (f, m) => console.warn(`⚠️ ${f}:`, m)
  );

  // تصدير أوامر Discord بصيغة JSON
  const outputPath = path.join(
    __dirname,
    'topgg-commands.json'
  );

  fs.writeFileSync(
    outputPath,
    JSON.stringify(commands, null, 2),
    'utf8'
  );

  console.log(`📦 تم تصدير ${commands.length} أمر إلى topgg-commands.json`);

  // تسجيل الأوامر عالمياً
  const rest = new REST({ version: '10' })
    .setToken(process.env.TOKEN);

  console.log(`🔄 جاري تسجيل ${commands.length} أمر عالمي...`);

  const r = await deployGlobalOnly({
    rest,
    Routes,
    clientId: process.env.CLIENT_ID,
    commands,
    extraGuildIds: [
      process.env.GUILD_ID,
      process.env.DISCORD_GUILD_ID
    ],
    log: (m) => console.log(' ·', m)
  });

  console.log(
    `✅ تم تسجيل ${r.registered} أمر عالمي.`
  );

  console.log(
    `🧹 نُظّفت أوامر السيرفر المكررة في ${r.cleanedGuilds.length} سيرفر.`
  );

  console.log('📋 الأوامر:');

  commands.forEach(c => {
    console.log(` ├─ /${c.name}`);
  });

  console.log('✅ انتهى التنفيذ بنجاح.');
}

if (require.main === module) {
  main().catch(err => {
    console.error('❌ خطأ:', err);
    process.exitCode = 1;
  });
}

module.exports = { main };
