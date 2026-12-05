'use strict';

const MAX_PATTERN = 100;
const MAX_INPUT = 300;
const MAX_UNBOUNDED = 2;
const MAX_REPEAT = 50;

/** @returns {{ok:true}|{ok:false, reason:string}} */
function validateSafeRegex(pattern) {
  if (typeof pattern !== 'string' || !pattern.length) return { ok: false, reason: 'empty' };
  if (pattern.length > MAX_PATTERN) return { ok: false, reason: 'too_long' };
  if (/\\[1-9]|\\k</.test(pattern)) return { ok: false, reason: 'backreference' };
  if (/\(\?[=!]|\(\?<[=!]/.test(pattern)) return { ok: false, reason: 'lookaround' };
  try { new RegExp(pattern, 'i'); } catch { return { ok: false, reason: 'syntax' }; }

  // مرور ساكن: مجموعات، أصناف أحرف، مكمِّمات
  const stack = []; // لكل مجموعة مفتوحة: { hasQuant, hasAlt }
  let unbounded = 0;
  let inClass = false;
  let lastClosed = null; // معلومات آخر مجموعة أُغلقت (للتحقق من تكميمها)
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') { i++; lastClosed = null; continue; }
    if (inClass) { if (c === ']') inClass = false; continue; }
    if (c === '[') { inClass = true; lastClosed = null; continue; }
    if (c === '(') { stack.push({ hasQuant: false, hasAlt: false }); lastClosed = null; continue; }
    if (c === ')') {
      lastClosed = stack.pop() || null;
      if (lastClosed && stack.length) {
        const parent = stack[stack.length - 1];
        parent.hasQuant = parent.hasQuant || lastClosed.hasQuant;
        parent.hasAlt = parent.hasAlt || lastClosed.hasAlt;
      }
      continue;
    }
    if (c === '|') { if (stack.length) stack[stack.length - 1].hasAlt = true; lastClosed = null; continue; }

    if (c === '?' && pattern[i - 1] === '(') continue; // بداية مجموعة غير ملتقِطة (?: / (?<name>
    let quant = null;
    if (c === '*' || c === '+') quant = { open: true };
    else if (c === '?') quant = { open: false };
    else if (c === '{') {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(i));
      if (m) {
        const min = Number(m[1]);
        const hasComma = m[2] !== undefined;
        const max = hasComma ? (m[3] === '' ? Infinity : Number(m[3])) : min;
        if ((max !== Infinity && max > MAX_REPEAT) || min > MAX_REPEAT) return { ok: false, reason: 'repeat_too_large' };
        quant = { open: max === Infinity };
        i += m[0].length - 1;
      }
    }
    if (quant) {
      // '?' بعد مكمِّم = lazy، ليس مكمِّماً جديداً
      const prev = pattern[i - 1];
      if (c === '?' && (prev === '*' || prev === '+' || prev === '?' || prev === '}')) { lastClosed = null; continue; }
      if (quant.open) { unbounded++; if (unbounded > MAX_UNBOUNDED) return { ok: false, reason: 'too_many_quantifiers' }; }
      if (lastClosed && (lastClosed.hasQuant || lastClosed.hasAlt)) return { ok: false, reason: 'nested_quantifier' };
      if (stack.length) stack[stack.length - 1].hasQuant = true;
      lastClosed = null;
      continue;
    }
    lastClosed = null;
  }
  if (stack.length) return { ok: false, reason: 'syntax' };
  return { ok: true };
}

const cache = new Map(); // pattern -> RegExp|null
function compile(pattern) {
  if (cache.has(pattern)) return cache.get(pattern);
  const v = validateSafeRegex(pattern);
  let re = null;
  if (v.ok) { try { re = new RegExp(pattern, 'i'); } catch { re = null; } }
  if (cache.size > 500) cache.clear();
  cache.set(pattern, re);
  return re;
}

function safeRegexTest(pattern, text) {
  const re = compile(pattern);
  if (!re) return false;
  return re.test(String(text || '').slice(0, MAX_INPUT));
}

module.exports = { validateSafeRegex, safeRegexTest, MAX_PATTERN, MAX_INPUT };
