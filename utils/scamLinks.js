'use strict';
const OFFICIAL = new Set(['discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net', 'discord.media', 'discord.gift', 'discord.new', 'discordstatus.com', 'steampowered.com', 'steamcommunity.com', 'steamstatic.com', 'steam.com']);
const BRANDS = ['discord', 'steam', 'nitro'];
const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'cutt.ly', 'is.gd', 'rb.gy', 'goo.gl', 'shorturl.at', 'tiny.cc', 'ow.ly']);
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac']);
const URL_RX = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;

function registrable(host) {
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  const tld = parts[parts.length - 1];
  const sld = parts[parts.length - 2];
  return tld.length === 2 && SECOND_LEVEL.has(sld) ? parts.slice(-3).join('.') : parts.slice(-2).join('.');
}

function deLeetVariants(s) {
  const base = s.replace(/0/g, 'o').replace(/3/g, 'e').replace(/5/g, 's').replace(/4/g, 'a');
  return [base.replace(/[1!|]/g, 'l'), base.replace(/[1!|]/g, 'i')];
}

function extractLinks(content) {
  const out = [];
  for (const m of String(content || '').matchAll(URL_RX)) {
    if (out.length >= 20) break;
    let raw = m[0].replace(/[),.;:!?\]]+$/, '');
    if (/^www\./i.test(raw)) raw = 'http://' + raw;
    try {
      const u = new URL(raw);
      const host = u.hostname.toLowerCase().replace(/\.$/, '');
      if (host) out.push({ raw, host, hasUserinfo: Boolean(u.username || u.password) });
    } catch { /* رابط مشوّه: يُتجاهل */ }
  }
  return out;
}

function matchesBlocked(host, blocked) {
  return blocked.some(d => host === d || host.endsWith('.' + d));
}

/** @returns {string|null} سبب الحجب أو null */
function evaluateScamLinks(content, config = {}) {
  const blocked = (Array.isArray(config.blockedDomains) ? config.blockedDomains : []).map(d => String(d).toLowerCase().trim()).filter(Boolean);
  for (const { host, hasUserinfo } of extractLinks(content)) {
    if (matchesBlocked(host, blocked)) return `نطاق محظور (${host})`;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || /^\[.*\]$/.test(host)) return 'رابط IP مباشر';
    if (hasUserinfo) return 'رابط مخادع (user@host)';
    if (host.split('.').some(l => l.startsWith('xn--'))) return `نطاق punycode مشبوه (${host})`;
    const reg = registrable(host);
    if (SHORTENERS.has(reg)) { if (config.blockShorteners) return `رابط مختصَر (${reg})`; continue; }
    if (OFFICIAL.has(reg)) continue;
    const flats = deLeetVariants(host.replace(/[-_.]/g, ''));
    if (flats.some(f => BRANDS.some(b => f.includes(b)))) return `انتحال علامة معروفة (${host})`;
  }
  return null;
}

module.exports = { evaluateScamLinks, extractLinks, registrable, OFFICIAL };
