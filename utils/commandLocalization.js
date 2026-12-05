'use strict';
const fs = require('fs');
const path = require('path');
const { LANGUAGES, DISCORD_LOCALES } = require('./languages');

const LOCALES_DIR = path.join(__dirname, 'commandLocales');
const NAME_RE = /^[-_\p{L}\p{N}\p{sc=Deva}\p{sc=Thai}]{1,32}$/u;
const EMOJI_PREFIX_RE = /^(?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*\s*)+/u;
const MAX_DESC = 100;
const MAX_COMMAND_CHARS = 8000;

function loadCommandLocales(dir = LOCALES_DIR) {
  const out = {};
  for (const lang of LANGUAGES) {
    const file = path.join(dir, `${lang.code}.json`);
    if (!fs.existsSync(file) || !lang.discord.length) continue;
    out[lang.code] = JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  return out;
}

const emojiPrefix = (s) => (typeof s === 'string' && s.match(EMOJI_PREFIX_RE)?.[0]) || '';

function buildDescription(source, translated) {
  if (typeof translated !== 'string') return null;
  const body = translated.replace(EMOJI_PREFIX_RE, '').trim();
  if (!body) return null;
  const prefix = emojiPrefix(source);
  const full = prefix ? `${prefix.trim()} ${body}` : body;
  return [...full].length <= MAX_DESC ? full : null;
}

function validName(n) {
  return typeof n === 'string' && NAME_RE.test(n) && n === n.toLowerCase();
}

function sizeOf(node) {
  let n = 0;
  const add = (s) => { if (typeof s === 'string') n += [...s].length; };
  (function walk(x) {
    add(x.name); add(x.description);
    if (x.type !== undefined && x.choices === undefined && typeof x.value === 'string') add(x.value);
    for (const loc of [x.name_localizations, x.description_localizations]) if (loc) Object.values(loc).forEach(add);
    (x.choices || []).forEach(c => { add(c.name); add(c.value); if (c.name_localizations) Object.values(c.name_localizations).forEach(add); });
    (x.options || []).forEach(walk);
  })(node);
  return n;
}

function strip(node) {
  delete node.name_localizations; delete node.description_localizations;
  (node.choices || []).forEach(c => { delete c.name_localizations; });
  (node.options || []).forEach(strip);
}

function localizeCommand(json, locales, warn = () => {}) {
  const apply = (node, pathParts, siblingNames) => {
    const key = pathParts.join('.');
    for (const [code, dict] of Object.entries(locales)) {
      const entry = dict[key];
      if (!entry) continue;
      const lang = LANGUAGES.find(l => l.code === code);
      for (const locale of lang.discord) {
        if (!DISCORD_LOCALES.has(locale)) { warn(`${code}: رمز Discord غير مدعوم ${locale}`); continue; }
        if (entry.description !== undefined) {
          const d = buildDescription(node.description, entry.description);
          if (d) (node.description_localizations ||= {})[locale] = d;
          else warn(`${code}:${key} وصف غير صالح (فارغ أو أطول من ${MAX_DESC})`);
        }
        if (entry.name !== undefined) {
          const taken = siblingNames[locale] || (siblingNames[locale] = new Set());
          if (!validName(entry.name)) warn(`${code}:${key} اسم غير صالح "${entry.name}"`);
          else if (taken.has(entry.name)) warn(`${code}:${key} اسم مكرر "${entry.name}"`);
          else { taken.add(entry.name); (node.name_localizations ||= {})[locale] = entry.name; }
        }
      }
    }
    for (const choice of node.choices || []) {
      const ckey = `${key}#${choice.value}`;
      for (const [code, dict] of Object.entries(locales)) {
        const entry = dict[ckey];
        if (!entry || entry.name === undefined) continue;
        const lang = LANGUAGES.find(l => l.code === code);
        const nm = typeof entry.name === 'string' ? entry.name.trim() : '';
        if (!nm || [...nm].length > MAX_DESC) { warn(`${code}:${ckey} اسم خيار غير صالح (فارغ أو أطول من ${MAX_DESC})`); continue; }
        for (const locale of lang.discord) {
          if (DISCORD_LOCALES.has(locale)) (choice.name_localizations ||= {})[locale] = nm;
        }
      }
    }
    const childNames = {};
    for (const child of node.options || []) apply(child, [...pathParts, child.name], childNames);
  };
  apply(json, [json.name], {});
  if (sizeOf(json) > MAX_COMMAND_CHARS) {
    warn(`/${json.name}: الحجم بعد الترجمة يتجاوز ${MAX_COMMAND_CHARS} حرفاً — أُسقطت ترجماته`);
    strip(json);
  }
  return json;
}

function localizeCommands(commands, locales = loadCommandLocales(), warn = () => {}) {
  const topNames = {};
  for (const json of commands) {
    localizeCommand(json, locales, warn);
    for (const [locale, n] of Object.entries(json.name_localizations || {})) {
      const set = topNames[locale] || (topNames[locale] = new Set());
      if (set.has(n)) { delete json.name_localizations[locale]; warn(`/${json.name}: اسم مترجم مكرر بين الأوامر (${locale}:${n})`); }
      else set.add(n);
    }
    if (json.name_localizations && !Object.keys(json.name_localizations).length) delete json.name_localizations;
  }
  return commands;
}

module.exports = { loadCommandLocales, localizeCommand, localizeCommands, buildDescription, validName, sizeOf, MAX_DESC, MAX_COMMAND_CHARS, LOCALES_DIR };
