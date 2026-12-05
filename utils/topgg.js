'use strict';
const { safeRequest } = require('./safeFetch');

const API_BASE = 'https://top.gg/api/bots';
const POST_INTERVAL_MS = 30 * 60 * 1000;
const FIRST_POST_DELAY_MS = 60 * 1000;

async function postStats(client, { request = safeRequest, env = process.env } = {}) {
  const token = String(env.TOPGG_TOKEN || '').trim();
  if (!token) return { skipped: 'no-token' };
  const botId = client?.user?.id;
  if (!botId) return { skipped: 'not-ready' };
  const serverCount = client.guilds?.cache?.size;
  if (!Number.isInteger(serverCount)) return { skipped: 'no-guild-count' };

  const res = await request(
    `${API_BASE}/${encodeURIComponent(botId)}/stats`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: token },
      body: JSON.stringify({ server_count: serverCount }),
    },
    { maxBytes: 64 * 1024, timeoutMs: 10_000 }
  );
  if (res.status >= 200 && res.status < 300) return { ok: true, serverCount, status: res.status };
  return { ok: false, status: res.status };
}

function startTopggStats(client, { request = safeRequest, env = process.env, log = console } = {}) {
  if (!String(env.TOPGG_TOKEN || '').trim()) return null;

  let failures = 0;
  let announced = false;
  const tick = async () => {
    try {
      const r = await postStats(client, { request, env });
      if (r.ok) {
        failures = 0;
        if (!announced) { announced = true; log.log(`[Top.gg] server count posting works (${r.serverCount}).`); }
      } else if (!r.skipped) {
        failures++;
        if (failures === 1 || failures % 12 === 0) log.warn(`[Top.gg] failed to post stats: HTTP ${r.status}`);
      }
    } catch (err) {
      failures++;
      if (failures === 1 || failures % 12 === 0) log.warn(`[Top.gg] failed to post stats: ${err.message}`);
    }
  };

  const first = setTimeout(tick, FIRST_POST_DELAY_MS);
  const timer = setInterval(tick, POST_INTERVAL_MS);
  first.unref?.();
  timer.unref?.();
  return { tick, stop() { clearTimeout(first); clearInterval(timer); } };
}

module.exports = { postStats, startTopggStats, API_BASE, POST_INTERVAL_MS };
