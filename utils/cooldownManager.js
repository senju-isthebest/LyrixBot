// Map<`${commandName}:${userId}`, lastUsedTimestampMs>
const lastUsed = new Map();

function getRemainingCooldown(commandName, userId, cooldownSeconds) {
  if (!cooldownSeconds || cooldownSeconds <= 0) return 0;

  const key = `${commandName}:${userId}`;
  const last = lastUsed.get(key);
  if (!last) return 0;

  const elapsedMs = Date.now() - last;
  const remainingMs = cooldownSeconds * 1000 - elapsedMs;
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

function recordUsage(commandName, userId) {
  lastUsed.set(`${commandName}:${userId}`, Date.now());
}

setInterval(() => {
  const now = Date.now();
  for (const [key, ts] of lastUsed) {
    if (now - ts > 60 * 60 * 1000) lastUsed.delete(key);
  }
}, 60 * 60 * 1000).unref?.();

module.exports = { getRemainingCooldown, recordUsage };
