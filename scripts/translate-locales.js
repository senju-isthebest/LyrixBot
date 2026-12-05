#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PROTECT_RE = /<[^>]+>|&[a-zA-Z]+;|&#\d+;|\{[^{}]+\}|%[sd]|`[^`]*`/g;

/** يستبدل العناصر الواجب حفظها حرفياً برموز آمنة. */
function protect(text) {
  const tokens = [];
  const masked = String(text).replace(PROTECT_RE, (m) => { tokens.push(m); return `XQ${tokens.length - 1}QX`; });
  return { masked, tokens };
}

function restore(translated, tokens) {
  let out = String(translated);
  for (let i = 0; i < tokens.length; i++) {
    const re = new RegExp(`XQ\\s*${i}\\s*QX`, 'gi');
    const hits = out.match(re);
    if (!hits || hits.length !== 1) return null;
    out = out.replace(re, () => tokens[i]);
  }
  return /XQ\s*\d+\s*QX/i.test(out) ? null : out;
}

async function translateProtected(text, translateFn, targetLang) {
  const { masked, tokens } = protect(text);
  const raw = await translateFn(masked, targetLang);
  const t = typeof raw === 'string' ? raw : raw?.translated;
  if (!t || !String(t).trim()) return null;
  return restore(t, tokens);
}

async function fillDictionary({ source, target, translateFn, targetLang, limit = Infinity, delay = 0, onProgress = () => {} }) {
  const dict = { ...target };
  let added = 0; const skipped = [];
  for (const key of Object.keys(source)) {
    if (dict[key] !== undefined) continue;
    if (added >= limit) break;
    if (typeof source[key] !== 'string' || !source[key].trim()) continue;
    let res = null;
    try { res = await translateProtected(source[key], translateFn, targetLang); } catch (e) { skipped.push(`${key} (${e.message})`); continue; }
    if (res === null) { skipped.push(key); continue; }
    dict[key] = res; added++;
    onProgress(added, dict);
    if (delay) await new Promise(r => setTimeout(r, delay));
  }
  const ordered = {};
  for (const k of Object.keys(source)) if (dict[k] !== undefined) ordered[k] = dict[k];
  return { added, skipped, dict: ordered };
}

/** مسارات أوامر السلاش (الأمر.الفرعي.الخيار) مع وصفها الأصلي. */
function collectCommandSources(commandsDir) {
  const { collectCommandData } = require('../utils/commandRegistry');
  const out = {};
  for (const cmd of collectCommandData(commandsDir, () => {}, { localize: false })) {
    (function walk(node, p) {
      out[p.join('.')] = node.description;
      for (const o of node.options || []) walk(o, [...p, o.name]);
    })(cmd, [cmd.name]);
  }
  return out;
}

async function main(argv = process.argv.slice(2), { translateFn } = {}) {
  const { LANGUAGES } = require('../utils/languages');
  const { EMOJI_PREFIX } = { EMOJI_PREFIX: /^(?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*\s*)+/u };
  const args = Object.fromEntries(argv.map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v === undefined ? true : v]; }));
  const anyFlag = args.dashboard || args.commands || args.bot;
  const wantDash = args.dashboard || !anyFlag;
  const wantCmds = args.commands || !anyFlag;
  const wantBot = args.bot || !anyFlag;
  const limit = args.limit ? parseInt(args.limit, 10) : Infinity;
  const delay = args.delay ? parseInt(args.delay, 10) : 150;
  const dry = !!args['dry-run'];
  const only = typeof args.lang === 'string' ? args.lang.split(',') : null;
  const fn = translateFn || (async (text, target) => (await require('../utils/translate').translateText(text, target, 'en')));
  const targets = LANGUAGES.filter(l => !['en', 'ar'].includes(l.code) && (!only || only.includes(l.code)));
  const report = [];

  if (wantDash) {
    const source = JSON.parse(fs.readFileSync(path.join(ROOT, 'dashboard/locales/en.json'), 'utf8'));
    for (const lang of targets) {
      const file = path.join(ROOT, 'dashboard/locales', `${lang.code}.json`);
      const target = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
      const save = (d) => { if (!dry) fs.writeFileSync(file, JSON.stringify(d, null, 2) + '\n'); };
      const r = await fillDictionary({ source, target, translateFn: fn, targetLang: lang.google, limit, delay, onProgress: (n, d) => { if (n % 25 === 0) save(d); } });
      save(r.dict);
      report.push(`dashboard/${lang.code}: +${r.added}, skipped ${r.skipped.length}, total ${Object.keys(r.dict).length}/${Object.keys(source).length}`);
    }
  }

  if (wantCmds) {
    const sources = collectCommandSources(path.join(ROOT, 'commands'));
    const enFile = path.join(ROOT, 'utils/commandLocales/en.json');
    const en = fs.existsSync(enFile) ? JSON.parse(fs.readFileSync(enFile, 'utf8')) : {};
    const source = {};
    for (const [p, ar] of Object.entries(sources)) source[p] = (en[p]?.description) || String(ar).replace(EMOJI_PREFIX, '').trim();
    for (const lang of targets.filter(l => l.discord.length)) {
      const file = path.join(ROOT, 'utils/commandLocales', `${lang.code}.json`);
      const existing = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
      const flat = Object.fromEntries(Object.entries(existing).map(([k, v]) => [k, v.description]).filter(([, d]) => d));
      const save = (d) => { if (!dry) fs.writeFileSync(file, JSON.stringify({ ...existing, ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, { ...(existing[k] || {}), description: v }])) }, null, 2) + '\n'); };
      const r = await fillDictionary({ source, target: flat, translateFn: fn, targetLang: lang.google, limit, delay, onProgress: (n, d) => { if (n % 25 === 0) save(d); } });
      for (const k of Object.keys(r.dict)) if ([...r.dict[k]].length > 100) { delete r.dict[k]; r.skipped.push(`${k} (>100 chars)`); }
      save(r.dict);
      report.push(`commands/${lang.code}: +${r.added}, skipped ${r.skipped.length}, total ${Object.keys(r.dict).length}/${Object.keys(source).length}`);
    }
  }
  if (wantBot) {
    const srcFile = path.join(ROOT, 'utils/botLocales/en.json');
    const source = fs.existsSync(srcFile) ? JSON.parse(fs.readFileSync(srcFile, 'utf8')) : {};
    for (const lang of targets) {
      const file = path.join(ROOT, 'utils/botLocales', `${lang.code}.json`);
      const target = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
      const save = (d) => { if (!dry) fs.writeFileSync(file, JSON.stringify(d, null, 2) + '\n'); };
      const r = await fillDictionary({ source, target, translateFn: fn, targetLang: lang.google, limit, delay, onProgress: (n, d) => { if (n % 25 === 0) save(d); } });
      save(r.dict);
      report.push(`bot/${lang.code}: +${r.added}, skipped ${r.skipped.length}, total ${Object.keys(r.dict).length}/${Object.keys(source).length}`);
    }
  }
  report.forEach(l => console.log(l));
  if (dry) console.log('(dry-run: لم تُكتب أي ملفات)');
  return report;
}

if (require.main === module) main().catch(e => { console.error('❌', e); process.exitCode = 1; });
module.exports = { protect, restore, translateProtected, fillDictionary, collectCommandSources, main };
