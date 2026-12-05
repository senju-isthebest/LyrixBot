'use strict';
const LANGUAGES = [
  { code: 'en',    native: 'English',             english: 'English',              discord: ['en-US', 'en-GB'], google: 'en',    rtl: false },
  { code: 'ar',    native: 'العربية',             english: 'Arabic',               discord: [],                 google: 'ar',    rtl: true  },
  { code: 'fr',    native: 'Français',            english: 'French',               discord: ['fr'],             google: 'fr',    rtl: false },
  { code: 'es',    native: 'Español',             english: 'Spanish',              discord: ['es-ES', 'es-419'], google: 'es',   rtl: false },
  { code: 'de',    native: 'Deutsch',             english: 'German',               discord: ['de'],             google: 'de',    rtl: false },
  { code: 'zh-CN', native: '简体中文',             english: 'Chinese (Simplified)', discord: ['zh-CN'],          google: 'zh-CN', rtl: false },
  { code: 'zh-TW', native: '繁體中文（台灣）',     english: 'Chinese (Traditional, Taiwan)', discord: ['zh-TW'], google: 'zh-TW', rtl: false },
  { code: 'ja',    native: '日本語',               english: 'Japanese',             discord: ['ja'],             google: 'ja',    rtl: false },
  { code: 'it',    native: 'Italiano',            english: 'Italian',              discord: ['it'],             google: 'it',    rtl: false },
  { code: 'pt',    native: 'Português (Brasil)',  english: 'Portuguese (Brazil)',  discord: ['pt-BR'],          google: 'pt',    rtl: false },
  { code: 'ru',    native: 'Русский',             english: 'Russian',              discord: ['ru'],             google: 'ru',    rtl: false },
  { code: 'tr',    native: 'Türkçe',              english: 'Turkish',              discord: ['tr'],             google: 'tr',    rtl: false },
  { code: 'ko',    native: '한국어',               english: 'Korean',               discord: ['ko'],             google: 'ko',    rtl: false },
  { code: 'hi',    native: 'हिन्दी',               english: 'Hindi',                discord: ['hi'],             google: 'hi',    rtl: false },
  { code: 'id',    native: 'Bahasa Indonesia',    english: 'Indonesian',           discord: ['id'],             google: 'id',    rtl: false },
];

const DISCORD_LOCALES = new Set([
  'id', 'da', 'de', 'en-GB', 'en-US', 'es-ES', 'es-419', 'fr', 'hr', 'it', 'lt', 'hu', 'nl', 'no', 'pl', 'pt-BR',
  'ro', 'fi', 'sv-SE', 'vi', 'tr', 'cs', 'el', 'bg', 'ru', 'uk', 'hi', 'th', 'zh-CN', 'ja', 'zh-TW', 'ko',
]);

const BY_CODE = new Map(LANGUAGES.map(l => [l.code, l]));
const SUPPORTED_CODES = LANGUAGES.map(l => l.code);
const DEFAULT_LANGUAGE = 'en';

const isSupported = (code) => typeof code === 'string' && BY_CODE.has(code);
const getLanguage = (code) => BY_CODE.get(code) || null;
const isRtl = (code) => !!BY_CODE.get(code)?.rtl;
const languageNames = () => Object.fromEntries(LANGUAGES.map(l => [l.code, l.native]));

function matchAcceptLanguage(header) {
  if (typeof header !== 'string' || !header.trim()) return null;
  const items = header.split(',').map((part, i) => {
    const [tag, ...params] = part.trim().split(';');
    const q = params.map(p => p.trim()).find(p => p.startsWith('q='));
    const quality = q ? parseFloat(q.slice(2)) : 1;
    return { tag: (tag || '').trim().toLowerCase(), q: Number.isFinite(quality) ? quality : 0, i };
  }).filter(x => x.tag && x.tag !== '*' && x.q > 0).sort((a, b) => b.q - a.q || a.i - b.i);
  for (const { tag } of items) {
    const base = tag.split('-')[0];
    if (base === 'zh') return /(^|-)(tw|hk|mo|hant)(-|$)/.test(tag) ? 'zh-TW' : 'zh-CN';
    const hit = SUPPORTED_CODES.find(c => c.toLowerCase() === base);
    if (hit) return hit;
  }
  return null;
}

module.exports = {
  LANGUAGES, DISCORD_LOCALES, SUPPORTED_CODES, DEFAULT_LANGUAGE,
  isSupported, getLanguage, isRtl, languageNames, matchAcceptLanguage,
};
