const fs = require('fs');
const path = require('path');

const STATUS_FILE = path.join(__dirname, '..', 'dashboard', 'data', 'live-status.json');

function ensureDir() {
  const dir = path.dirname(STATUS_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function startDashboardBridge(client, voiceUsers, intervalMs = 5000) {
  ensureDir();

  const startedAt = Date.now();

  function write() {
    try {
      const totalMemberCount = client.guilds.cache.reduce((sum, g) => sum + (g.memberCount || 0), 0);
      const payload = {
        online: true,
        botTag: client.user?.tag ?? null,
        ping: Math.round(client.ws.ping),
        uptimeMs: Date.now() - startedAt,
        guildMemberCount: totalMemberCount || null,
        voiceActiveCount: voiceUsers ? voiceUsers.size : 0,
        dbConnected: true,
        updatedAt: Date.now(),
      };
      fs.writeFileSync(STATUS_FILE, JSON.stringify(payload), 'utf8');
    } catch (err) {
      console.error('[DashboardBridge] فشل كتابة حالة البوت:', err.message);
    }
  }

  write();
  return setInterval(write, intervalMs);
}

module.exports = { startDashboardBridge, STATUS_FILE };
