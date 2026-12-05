const usageLog = new Map();

function checkAndRecordGlobalUsage(userId, maxRequests, windowSeconds) {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;

  let timestamps = usageLog.get(userId) || [];
  timestamps = timestamps.filter(ts => now - ts < windowMs); // نظّف القديم خارج النافذة

  if (timestamps.length >= maxRequests) {
    const oldestInWindow = timestamps[0];
    const retryAfterMs = windowMs - (now - oldestInWindow);
    usageLog.set(userId, timestamps);
    return { limited: true, retryAfterSeconds: Math.ceil(retryAfterMs / 1000) };
  }

  timestamps.push(now);
  usageLog.set(userId, timestamps);
  return { limited: false, retryAfterSeconds: 0 };
}

setInterval(() => {
  const now = Date.now();
  const staleMs = 5 * 60 * 1000; // أطول من أي نافذة منطقية بكثير
  for (const [userId, timestamps] of usageLog) {
    const fresh = timestamps.filter(ts => now - ts < staleMs);
    if (fresh.length === 0) usageLog.delete(userId);
    else usageLog.set(userId, fresh);
  }
}, 5 * 60 * 1000).unref?.();

module.exports = { checkAndRecordGlobalUsage };
