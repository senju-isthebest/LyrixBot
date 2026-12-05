const RELATIVE_DURATION_RE = /^\s*(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|week|weeks)\s*$/i;

const UNIT_TO_MS = {
  m: 60_000,
  min: 60_000,
  mins: 60_000,
  minute: 60_000,
  minutes: 60_000,
  h: 3_600_000,
  hr: 3_600_000,
  hrs: 3_600_000,
  hour: 3_600_000,
  hours: 3_600_000,
  d: 86_400_000,
  day: 86_400_000,
  days: 86_400_000,
  w: 604_800_000,
  week: 604_800_000,
  weeks: 604_800_000,
};

function toUnixSeconds(ms) {
  return Math.floor(ms / 1000);
}

function parseDurationToMs(input) {
  if (!input || typeof input !== 'string') return null;

  const match = input.match(RELATIVE_DURATION_RE);
  if (!match) return null;

  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;

  return amount * UNIT_TO_MS[unit];
}

const TZ_RE = /([+-]\d{2}:\d{2}|Z)$/;

function parseUntilToUnix(input) {
  if (!input || typeof input !== 'string') return null;

  const trimmed = input.trim();
  const hasTz = TZ_RE.test(trimmed);

  let normalized;
  if (hasTz) {
    normalized = trimmed
      .replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})(?::\d{2})?/, '$1T$2:00')
      .replace(/^(\d{4}\/\d{2}\/\d{2})\s+(\d{1,2}:\d{2})(?::\d{2})?/, '$1T$2:00');
  } else {
    const offset = -new Date().getTimezoneOffset();
    const sign = offset >= 0 ? '+' : '-';
    const absH = Math.floor(Math.abs(offset) / 60);
    const absM = Math.abs(offset) % 60;
    const tz = `${sign}${String(absH).padStart(2, '0')}:${String(absM).padStart(2, '0')}`;
    normalized = trimmed
      .replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})(?::\d{2})?$/, `$1T$2:00${tz}`)
      .replace(/^(\d{4}\/\d{2}\/\d{2})\s+(\d{1,2}:\d{2})(?::\d{2})?$/, `$1T$2:00${tz}`);
  }

  const date = new Date(normalized);
  const ms = date.getTime();
  if (Number.isNaN(ms)) return null;

  return toUnixSeconds(ms);
}

function parseBonusEndTimestamp({ duration, until, nowMs = Date.now() }) {
  if (duration && until) {
    throw new Error('لا يمكن استخدام duration و until معاً.');
  }

  if (!duration && !until) {
    throw new Error('لازم تحدد مدة أو وقت انتهاء.');
  }

  if (duration) {
    const durationMs = parseDurationToMs(duration);
    if (!durationMs) {
      throw new Error('صيغة المدة غير صحيحة. أمثلة صحيحة: 30m, 12h, 3d, 1week');
    }
    return toUnixSeconds(nowMs + durationMs);
  }

  const unix = parseUntilToUnix(until);
  if (!unix) {
    throw new Error('صيغة وقت الانتهاء غير صحيحة. مثال: 2026-05-30 16:30');
  }

  return unix;
}

function discordTimestamp(unixSeconds, style = 'F') {
  return `<t:${Math.floor(unixSeconds)}:${style}>`;
}

module.exports = {
  parseDurationToMs,
  parseUntilToUnix,
  parseBonusEndTimestamp,
  discordTimestamp,
};
