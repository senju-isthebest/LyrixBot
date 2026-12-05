'use strict';
const fs = require('fs');
const path = require('path');
const { LANGUAGES, isSupported, DEFAULT_LANGUAGE } = require('./languages');

const DIR = path.join(__dirname, 'botLocales');
const cache = new Map();

function loadCatalog(code) {
  if (cache.has(code)) return cache.get(code);
  let data = {};
  try { data = JSON.parse(fs.readFileSync(path.join(DIR, `${code}.json`), 'utf8')); } catch { data = {}; }
  cache.set(code, data);
  return data;
}
/** للاختبارات وللتحديث الساخن بعد تشغيل سكربت الترجمة. */
function clearBotLocaleCache() { cache.clear(); }

function fromDiscordLocale(locale) {
  if (typeof locale !== 'string' || !locale) return null;
  const hit = LANGUAGES.find(l => l.discord.includes(locale));
  if (hit) return hit.code;
  const base = locale.toLowerCase().split('-')[0];
  if (base === 'zh') return null; // zh-CN / zh-TW معروفة صراحةً أعلاه؛ أي نوع آخر لا نخمّنه
  return LANGUAGES.find(l => l.code.toLowerCase() === base)?.code || null;
}

function guildConfigLang(guildId) {
  if (!guildId) return 'ar';
  try {
    const v = require('./configResolver').getConfig(String(guildId), 'BOT_LANGUAGE');
    return typeof v === 'string' && v ? v : 'ar';
  } catch { return 'ar'; }
}

function userConfigLang(ctx, guildId) {
  const userId = ctx?.user?.id || ctx?.author?.id || ctx?.member?.id || null;
  if (!userId || !guildId) return null;
  try {
    const v = require('./database').getUserBotLanguage(userId, guildId);
    return isSupported(v) ? v : null; // قيمة قديمة/تالفة تُتجاهل بدل أن تكسر الرد
  } catch { return null; }
}

function resolveBotLang(ctx) {
  if (typeof ctx === 'string') {
    if (isSupported(ctx)) return ctx;               // رمز لغة صريح
    return resolveBotLang({ guildId: ctx });         // معرّف سيرفر
  }
  const guildId = ctx?.guildId || ctx?.guild?.id || null;
  const personal = userConfigLang(ctx, guildId); // تفضيل العضو الشخصي (لهذا السيرفر) يغلب إعداد السيرفر
  if (personal) return personal;
  const setting = guildConfigLang(guildId);
  if (setting !== 'auto') return isSupported(setting) ? setting : 'ar';
  return fromDiscordLocale(ctx?.locale) || fromDiscordLocale(ctx?.guildLocale) || DEFAULT_LANGUAGE;
}

function format(str, vars) {
  if (!vars) return str;
  return str.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
}

function lookup(lang, key) {
  for (const code of [lang, 'en', 'ar']) {
    const v = loadCatalog(code)[key];
    if (typeof v === 'string' && v !== '') return v;
  }
  return null;
}

function botT(ctx, key, vars) {
  const raw = lookup(resolveBotLang(ctx), key);
  return raw === null ? key : format(raw, vars);
}

module.exports = { botT, resolveBotLang, fromDiscordLocale, clearBotLocaleCache, loadCatalog };
