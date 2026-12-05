const fs = require('fs');
const path = require('path');

const STATUS_FILE = path.join(__dirname, '..', 'data', 'live-status.json');
const STALE_AFTER_MS = 20_000; // لو آخر تحديث أقدم من 20 ثانية، نعتبر البوت غير متصل

function formatUptime(ms) {
  if (!ms || ms < 0) return '—';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  parts.push(`${m}m`);
  return parts.join(' ');
}

function getLiveStatus() {
  try {
    const raw = fs.readFileSync(STATUS_FILE, 'utf8');
    const data = JSON.parse(raw);
    const isStale = Date.now() - data.updatedAt > STALE_AFTER_MS;

    return {
      online: data.online && !isStale,
      ping: data.ping ?? null,
      uptime: formatUptime(data.uptimeMs),
      guildMemberCount: data.guildMemberCount ?? '—',
      voiceActiveCount: data.voiceActiveCount ?? 0,
      dbConnected: !!data.dbConnected,
    };
  } catch {
    return {
      online: false,
      ping: null,
      uptime: '—',
      guildMemberCount: '—',
      voiceActiveCount: 0,
      dbConnected: false,
    };
  }
}

module.exports = { getLiveStatus };
