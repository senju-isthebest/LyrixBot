'use strict';

const dns = require('dns');
const net = require('net');
const { fetch: undiciFetch, Agent } = require('undici');

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_REDIRECTS = 3;
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function sniffImageMime(buf) {
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
  return null;
}

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function inRange(intIp, base, maskBits) {
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (intIp & mask) === (ipv4ToInt(base) & mask);
}

const IPV4_BLOCKED_RANGES = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4], ['255.255.255.255', 32],
];

function isPrivateIPv4(ip) {
  const intIp = ipv4ToInt(ip);
  if (intIp === null) return true; // ما قدرنا نفسّره -> نعامله كغير آمن
  return IPV4_BLOCKED_RANGES.some(([base, bits]) => inRange(intIp, base, bits));
}

function isPrivateIPv6(ip) {
  const norm = ip.toLowerCase();
  if (norm === '::1' || norm === '::') return true; // loopback / unspecified
  const mapped = norm.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/) || norm.match(/^64:ff9b::(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  if (norm.startsWith('fc') || norm.startsWith('fd')) return true; // fc00::/7 (Unique Local)
  if (/^fe[89ab]/.test(norm)) return true; // fe80::/10 (link-local)
  if (norm.startsWith('ff')) return true; // ff00::/8 (multicast)
  if (norm.startsWith('2001:db8')) return true; // موثّق فقط (RFC 3849)
  return false;
}

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (net.isIPv6(ip)) return isPrivateIPv6(ip);
  return true; // شكل غير معروف -> غير آمن افتراضياً
}

function isTestAllowedIp(ip, opts) {
  return process.env.NODE_ENV === 'test'
    && Array.isArray(opts.testAllowlistIps)
    && opts.testAllowlistIps.includes(ip);
}

function assertPublicHostname(hostname, opts) {
  if (net.isIP(hostname) && !isTestAllowedIp(hostname, opts) && isPrivateIp(hostname)) {
    throw new Error(`رابط مرفوض: يشير إلى عنوان شبكة داخلي/محجوز (${hostname}).`);
  }
}

function buildSafeAgent(opts) {
  return new Agent({
    connect: {
      lookup(hostname, options, callback) {
        dns.lookup(hostname, { all: true }, (err, addresses) => {
          if (err) return callback(err);
          if (!addresses || !addresses.length) {
            return callback(new Error(`تعذّر تحليل النطاق: ${hostname}`));
          }
          const blocked = addresses.find((a) => !isTestAllowedIp(a.address, opts) && isPrivateIp(a.address));
          if (blocked) {
            return callback(new Error(`رابط مرفوض: ${hostname} يشير إلى عنوان شبكة داخلي/محجوز (${blocked.address}).`));
          }
          const first = addresses[0];
          callback(null, first.address, first.family);
        });
      },
    },
  });
}

function parseAndValidateUrl(rawUrl, opts) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('رابط غير صالح.');
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new Error('يُسمح فقط بروابط http:// أو https://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('روابط تحتوي بيانات اعتماد (user:pass@) غير مسموحة.');
  }
  assertPublicHostname(parsed.hostname, opts);
  return parsed;
}

async function readBodyWithCap(body, maxBytes, controller, tooLargeMessage = 'الصورة أكبر من الحد المسموح.') {
  const chunks = [];
  let total = 0;
  for await (const chunk of body) {
    total += chunk.length;
    if (total > maxBytes) {
      controller.abort(new Error('TOO_LARGE'));
      throw new Error(tooLargeMessage);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function fetchRemoteImage(rawUrl, opts = {}) {
  const {
    maxBytes = 10 * 1024 * 1024,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxRedirects = DEFAULT_MAX_REDIRECTS,
  } = opts;

  const agent = buildSafeAgent(opts);
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = parseAndValidateUrl(currentUrl, opts);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('TIMEOUT')), timeoutMs);

    let res;
    try {
      res = await undiciFetch(parsed.href, {
        dispatcher: agent,
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'LyrixBot-ImageFetch/1.0' },
      });
    } catch (err) {
      clearTimeout(timer);
      const causeMsg = err?.cause?.message || err.message || '';
      if (causeMsg.includes('رابط مرفوض')) throw new Error(causeMsg);
      if (controller.signal.aborted) throw new Error('انتهت مهلة تحميل الصورة.');
      throw new Error(`فشل الاتصال بالرابط: ${err.message}`);
    }

    if (REDIRECT_STATUSES.has(res.status)) {
      clearTimeout(timer);
      const location = res.headers.get('location');
      if (!location) throw new Error('استجابة تحويل (redirect) بلا رابط وجهة.');
      if (hop === maxRedirects) throw new Error('عدد كبير جداً من التحويلات (redirects).');
      currentUrl = new URL(location, parsed).href; // يدعم روابط نسبية بالتحويل
      continue;
    }

    if (!res.ok) {
      clearTimeout(timer);
      throw new Error(`فشل تحميل الصورة (HTTP ${res.status}).`);
    }

    const declaredLen = Number(res.headers.get('content-length') || 0);
    if (declaredLen && declaredLen > maxBytes) {
      clearTimeout(timer);
      throw new Error('الصورة أكبر من الحد المسموح.');
    }

    let buffer;
    try {
      buffer = await readBodyWithCap(res.body, maxBytes, controller);
    } catch (err) {
      if (controller.signal.aborted && err.message !== 'الصورة أكبر من الحد المسموح.') {
        throw new Error('انتهت مهلة تحميل الصورة.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }

    const sniffed = sniffImageMime(buffer);
    if (!sniffed) {
      throw new Error('الملف المحمّل ليس صورة مدعومة (PNG/JPEG/GIF/WEBP).');
    }

    return { buffer, contentType: sniffed };
  }

  throw new Error('عدد كبير جداً من التحويلات (redirects).');
}

async function safeRequest(rawUrl, requestOptions = {}, opts = {}) {
  const {
    maxBytes = 5 * 1024 * 1024,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxRedirects = DEFAULT_MAX_REDIRECTS,
    readBody = true,
  } = opts;

  const agent = buildSafeAgent(opts);
  let currentUrl = rawUrl;
  let currentMethod = requestOptions.method || 'GET';

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = parseAndValidateUrl(currentUrl, opts);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('TIMEOUT')), timeoutMs);

    let res;
    try {
      res = await undiciFetch(parsed.href, {
        method: currentMethod,
        headers: requestOptions.headers,
        body: currentMethod === 'GET' || currentMethod === 'HEAD' ? undefined : requestOptions.body,
        dispatcher: agent,
        redirect: 'manual',
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const causeMsg = err?.cause?.message || err.message || '';
      if (causeMsg.includes('رابط مرفوض')) throw new Error(causeMsg);
      if (controller.signal.aborted) throw new Error('انتهت المهلة.');
      throw new Error(`فشل الاتصال بالرابط: ${err.message}`);
    }

    if (REDIRECT_STATUSES.has(res.status)) {
      clearTimeout(timer);
      const location = res.headers.get('location');
      if (!location) throw new Error('استجابة تحويل (redirect) بلا رابط وجهة.');
      if (hop === maxRedirects) throw new Error('عدد كبير جداً من التحويلات (redirects).');
      currentUrl = new URL(location, parsed).href; // يدعم روابط نسبية بالتحويل
      currentMethod = 'GET'; // نفس سلوك المتصفحات: تحويل 3xx يتبع بـ GET بعد أول قفزة
      continue;
    }

    if (!readBody) {
      clearTimeout(timer);
      return { status: res.status, headers: res.headers, buffer: null };
    }

    const declaredLen = Number(res.headers.get('content-length') || 0);
    if (declaredLen && declaredLen > maxBytes) {
      clearTimeout(timer);
      throw new Error('المحتوى أكبر من الحد المسموح.');
    }

    let buffer;
    try {
      buffer = await readBodyWithCap(res.body, maxBytes, controller, 'المحتوى أكبر من الحد المسموح.');
    } catch (err) {
      if (controller.signal.aborted && !err.message.includes('أكبر من الحد المسموح')) {
        throw new Error('انتهت المهلة.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }

    return { status: res.status, headers: res.headers, buffer };
  }

  throw new Error('عدد كبير جداً من التحويلات (redirects).');
}

module.exports = {
  fetchRemoteImage,
  safeRequest,
  isPrivateIp,
  sniffImageMime,
};
