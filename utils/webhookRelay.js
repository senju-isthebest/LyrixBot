const { safeRequest } = require('./safeFetch');
const { getActiveWebhookRelaysForEvent, recordWebhookRelayAttempt } = require('./database');
const { WEBHOOK_RELAY_TIMEOUT_MS } = require('./config');

function relayEvent(guildId, eventType, data = {}) {
  let relays;
  try {
    relays = getActiveWebhookRelaysForEvent(guildId, eventType);
  } catch (err) {
    console.error('[WebhookRelay] DB read error:', err.message);
    return;
  }
  if (!relays.length) return;

  const payload = {
    event: eventType,
    guildId,
    timestamp: new Date().toISOString(),
    data,
  };

  for (const relay of relays) {
    sendWebhook(relay.url, payload)
      .then(() => recordWebhookRelayAttempt(relay.id, { success: true }))
      .catch(err => {
        console.error(`[WebhookRelay] Failed to deliver to ${relay.url}:`, err.message);
        recordWebhookRelayAttempt(relay.id, { success: false, error: err.message });
      });
  }
}

async function sendTestWebhook(relay) {
  const payload = {
    event: 'test_ping',
    guildId: relay.guild_id,
    timestamp: new Date().toISOString(),
    data: { note: 'Manual health-check ping from Lyrix dashboard — not a real event.' },
  };
  try {
    await sendWebhook(relay.url, payload);
    recordWebhookRelayAttempt(relay.id, { success: true });
    return { success: true };
  } catch (err) {
    recordWebhookRelayAttempt(relay.id, { success: false, error: err.message });
    return { success: false, error: err.message };
  }
}

async function sendWebhook(url, payload) {
  const res = await safeRequest(
    url,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) },
    { timeoutMs: WEBHOOK_RELAY_TIMEOUT_MS, readBody: false, testAllowlistIps: ['127.0.0.1'] }
  );
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
}

module.exports = { relayEvent, sendTestWebhook };
