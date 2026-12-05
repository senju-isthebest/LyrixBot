'use strict';

const https = require('https');
const http  = require('http');

const urlCache = new Map();

function pad(n, digits = 3) {
  return String(n).padStart(digits, '0');
}

function probeUrl(url, headers = {}, redirects = 0) {
  return new Promise((resolve) => {
    if (redirects > 5) return resolve(null);
    let parsed;
    try { parsed = new URL(url); } catch (_) { return resolve(null); }
    if (!['http:', 'https:'].includes(parsed.protocol)) return resolve(null);

    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.request({
      method:   'GET',
      hostname: parsed.hostname,
      path:     parsed.pathname + parsed.search,
      timeout:  8000,
      headers: {
        'Range':           'bytes=0-0',
        'User-Agent':      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept':          'audio/mpeg, audio/*, */*',
        'Accept-Encoding': 'identity',
        ...headers,
      },
    }, (res) => {
      req.destroy();
      const { statusCode, headers: rh } = res;
      console.log(`[AudioResolver] 🔍 ${url.slice(0, 72)} → ${statusCode}`);

      if ([301, 302, 307, 308].includes(statusCode) && rh.location) {
        const next = rh.location.startsWith('http')
          ? rh.location
          : `${parsed.protocol}//${parsed.host}${rh.location}`;
        return probeUrl(next, headers, redirects + 1).then(resolve);
      }
      resolve(statusCode === 200 || statusCode === 206 ? url : null);
    });

    req.on('timeout', () => { req.destroy(); console.log(`[AudioResolver] ⏱️ Timeout: ${url.slice(0, 60)}`); resolve(null); });
    req.on('error',   (e) => { console.log(`[AudioResolver] ❌ ${e.message}`); resolve(null); });
    req.end();
  });
}

function buildCandidates(reciter, surahNumber) {
  const candidates = [];

  if (reciter.quranicaudio) {
    candidates.push({
      label: 'quranicaudio',
      url:   `https://download.quranicaudio.com/quran/${reciter.quranicaudio}/${pad(surahNumber)}.mp3`,
      headers: {},
    });
  }

  if (reciter.mp3quranServer && reciter.mp3quranFolder) {
    candidates.push({
      label: 'mp3quran',
      url:   `https://${reciter.mp3quranServer}.mp3quran.net/${reciter.mp3quranFolder}/${pad(surahNumber)}.mp3`,
      headers: {
        'Referer': 'https://mp3quran.net/',
        'Accept':  'audio/mpeg, audio/*, */*',
      },
    });
  }

  if (reciter.islamicNetworkId) {
    candidates.push({
      label: 'islamic.network',
      url:   `https://cdn.islamic.network/quran/audio-surah/128/${reciter.islamicNetworkId}/${surahNumber}.mp3`,
      headers: {},
    });
    candidates.push({
      label: 'islamic.network-64',
      url:   `https://cdn.islamic.network/quran/audio-surah/64/${reciter.islamicNetworkId}/${surahNumber}.mp3`,
      headers: {},
    });
  }

  return candidates;
}

async function resolveAudioUrl(reciter, surahNumber, skipCache = false) {
  if (!reciter || typeof reciter !== 'object') {
    console.error('[AudioResolver] ❌ Invalid reciter');
    return null;
  }
  if (!surahNumber || surahNumber < 1 || surahNumber > 114) {
    console.error(`[AudioResolver] ❌ Invalid surahNumber: ${surahNumber}`);
    return null;
  }

  const cacheKey = `${reciter.id}_${surahNumber}`;

  if (!skipCache && urlCache.has(cacheKey)) {
    const cached = urlCache.get(cacheKey);
    console.log(`[AudioResolver] 📦 Cache: ${reciter.id}/${surahNumber} → ${cached.label}`);
    return cached;
  }

  const candidates = buildCandidates(reciter, surahNumber);
  console.log(`[AudioResolver] 🔎 ${reciter.id} surah ${surahNumber} — testing ${candidates.length} sources`);

  for (const c of candidates) {
    const working = await probeUrl(c.url, c.headers);
    if (working) {
      const result = { url: working, label: c.label, headers: c.headers };
      urlCache.set(cacheKey, result);
      console.log(`[AudioResolver] ✅ ${reciter.id}/${surahNumber} → ${c.label}`);
      return result;
    }
    console.log(`[AudioResolver] ✗ ${c.label}`);
  }

  // Last resort: live stream
  if (reciter.stream) {
    console.log(`[AudioResolver] ⚠️ Using live stream for ${reciter.id}`);
    return { url: reciter.stream, label: 'stream-live', headers: {} };
  }

  console.error(`[AudioResolver] ❌ No source found for ${reciter.id} surah ${surahNumber}`);
  return null;
}

function fetchAudioStream(url, extraHeaders = {}, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Too many redirects'));
    let parsed;
    try { parsed = new URL(url); } catch (_) { return reject(new Error(`Invalid URL: ${url}`)); }

    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.get({
      hostname: parsed.hostname,
      path:     parsed.pathname + parsed.search,
      timeout:  15000,
      headers: {
        'User-Agent':      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept':          'audio/mpeg, audio/*, */*',
        'Accept-Encoding': 'identity',
        'Connection':      'keep-alive',
        ...extraHeaders,
      },
    }, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location) {
        req.destroy();
        const next = res.headers.location.startsWith('http')
          ? res.headers.location
          : `${parsed.protocol}//${parsed.host}${res.headers.location}`;
        return fetchAudioStream(next, extraHeaders, redirects + 1).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200 && res.statusCode !== 206) {
        req.destroy();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      res.on('error', (e) => console.error(`[AudioResolver] Stream error: ${e.message}`));
      resolve(res);
    });
    req.on('error',   reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

function clearCache(reciterId, surahNumber) {
  if (reciterId && surahNumber) urlCache.delete(`${reciterId}_${surahNumber}`);
  else if (reciterId) { for (const k of urlCache.keys()) if (k.startsWith(reciterId)) urlCache.delete(k); }
  else urlCache.clear();
  console.log(`[AudioResolver] 🗑️ Cache cleared`);
}

module.exports = { resolveAudioUrl, fetchAudioStream, clearCache, pad };