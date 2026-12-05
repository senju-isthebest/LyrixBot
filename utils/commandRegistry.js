'use strict';
const fs = require('fs');
const path = require('path');
const { localizeCommands } = require('./commandLocalization');

const GUILD_CONTEXT = 0; // InteractionContextType.Guild
const GUILD_INSTALL = 0; // ApplicationIntegrationType.GuildInstall

function collectCommandData(dir, warn = () => {}, { localize = true } = {}) {
  const out = [];
  (function walk(d) {
    if (!fs.existsSync(d)) return;
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!entry.name.endsWith('.js')) continue;
      try {
        const cmd = require(full);
        if (!cmd.data) continue;
        const json = structuredClone(cmd.data.toJSON());
        json.contexts = [GUILD_CONTEXT];
        json.integration_types = [GUILD_INSTALL];
        delete json.dm_permission; // مستبدل بـ contexts
        out.push(json);
      } catch (e) { warn(entry.name, e.message); }
    }
  })(dir);
  if (localize) localizeCommands(out, undefined, (m) => warn('commandLocales', m));
  return out;
}

async function deployGlobalOnly({ rest, Routes, clientId, commands, extraGuildIds = [], log = () => {} }) {
  await rest.put(Routes.applicationCommands(clientId), { body: commands });
  log(`registered ${commands.length} global commands`);

  let guildIds = [];
  try {
    const guilds = await rest.get(Routes.userGuilds());
    guildIds = Array.isArray(guilds) ? guilds.map(g => String(g.id)) : [];
  } catch (e) { log(`could not list guilds (${e.message}); cleaning only explicit ids`); }
  const targets = [...new Set([...guildIds, ...extraGuildIds.filter(Boolean).map(String)])];
  const cleaned = [];
  for (const gid of targets) {
    try {
      const existing = await rest.get(Routes.applicationGuildCommands(clientId, gid));
      if (Array.isArray(existing) && existing.length === 0) continue; // لا شيء لتنظيفه
      await rest.put(Routes.applicationGuildCommands(clientId, gid), { body: [] });
      cleaned.push(gid);
    } catch (e) { log(`guild ${gid}: cleanup failed (${e.message})`); }
  }
  return { registered: commands.length, cleanedGuilds: cleaned };
}

module.exports = { collectCommandData, deployGlobalOnly };
