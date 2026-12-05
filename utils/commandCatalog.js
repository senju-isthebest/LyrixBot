'use strict';
const fs = require('fs');
const path = require('path');

let cache = null;

function describe(data) {
  let text = '';
  try {
    const json = typeof data.toJSON === 'function' ? data.toJSON() : data;
    const loc = json && json.description_localizations;
    text = (loc && (loc['en-US'] || loc['en-GB'])) || (json && json.description) || '';
  } catch { /* fall through to the fallback below */ }
  if (!text) {
    try {
      const loc = data.description_localizations;
      text = (loc && (loc['en-US'] || loc['en-GB'])) || data.description || '';
    } catch { /* ignore */ }
  }
  return String(text || '').trim();
}

function walk(dir, category, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, category === 'general' ? entry.name : category, out);
    else if (entry.name.endsWith('.js')) {
      try {
        const cmd = require(full);
        if (cmd?.data?.name) out.set(cmd.data.name, { category, description: describe(cmd.data) });
      } catch { /* ملف معطوب: تخطّه */ }
    }
  }
}

function getCommandCatalog(commandsDir = path.join(__dirname, '..', 'commands')) {
  if (cache && cache.dir === commandsDir) return cache.list;
  const out = new Map();
  walk(commandsDir, 'general', out);
  const list = [...out.entries()]
    .map(([name, meta]) => ({ name, category: meta.category, description: meta.description }))
    .sort((a, b) => a.name.localeCompare(b.name));
  cache = { dir: commandsDir, list };
  return list;
}

function isKnownCommand(name) {
  return typeof name === 'string' && getCommandCatalog().some(c => c.name === name);
}

module.exports = { getCommandCatalog, isKnownCommand };
