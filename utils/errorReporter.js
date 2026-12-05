const { OWNER_IDS } = require('./config');

let _client = null;
let _lastError = null;

function attachClient(client) {
  _client = client;
}

function getLastError() {
  return _lastError;
}

async function reportError(context, err, opts = {}) {
  const message = err?.stack || err?.message || String(err);
  console.error(`${context}`, err);

  _lastError = { context, message: err?.message ?? String(err), at: new Date().toISOString() };

  if (opts.critical && _client) {
    for (const ownerId of OWNER_IDS) {
      try {
        const owner = await _client.users.fetch(ownerId).catch(() => null);
        if (!owner) continue;
        await owner.send({
          content: [
            '🚨 **خطأ حرج في البوت**',
            `📍 المصدر: \`${context}\``,
            '```',
            message.slice(0, 1500),
            '```',
          ].join('\n'),
        }).catch(() => {});
      } catch { }
    }
  }
}

module.exports = { attachClient, reportError, getLastError };
