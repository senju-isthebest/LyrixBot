'use strict';
const MAX_ADJUSTMENT = 1_000_000_000;
const SNOWFLAKE_RE = /^\d{15,25}$/;

function parsePointsAmount(raw) {
  let n;
  if (typeof raw === 'number') n = raw;
  else if (typeof raw === 'string' && /^\s*[+-]?\d{1,12}\s*$/.test(raw)) n = Number(raw.trim());
  else return null;
  if (!Number.isSafeInteger(n) || n === 0 || Math.abs(n) > MAX_ADJUSTMENT) return null;
  return n;
}

const isValidUserId = (v) => typeof v === 'string' && SNOWFLAKE_RE.test(v);

module.exports = { parsePointsAmount, isValidUserId, MAX_ADJUSTMENT };
