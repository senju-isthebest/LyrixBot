const { REST, Routes } = require('discord.js');
require('dotenv').config();

if (!process.argv.includes('--yes')) {
  console.log('⚠️ هذا يحذف كل الأوامر العالمية. أعد التشغيل مع --yes للتأكيد، ثم شغّل node deploy-commands.js.');
  process.exit(0);
}

const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);
(async () => {
  try {
    await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: [] });
    console.log('✅ حُذفت الأوامر العالمية. شغّل الآن: node deploy-commands.js');
  } catch (err) {
    console.error('❌ خطأ:', err);
    process.exitCode = 1;
  }
})();
