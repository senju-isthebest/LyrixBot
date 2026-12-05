(function () {
  async function refreshTelemetry() {
    if (document.hidden) return; // لا نستعلم والتبويب مخفي (توفير طلبات)
    const wrap = document.getElementById('telemetry-wrap');
    if (!wrap) return;
    try {
      const res = await fetch('/api/telemetry');
      const t = await res.json();
      document.getElementById('tm-status-dot').className = `dot ${t.online ? 'online' : 'offline'}`;
      document.getElementById('tm-members').textContent = t.guildMemberCount;
      document.getElementById('tm-voice').textContent = t.voiceActiveCount;
      document.getElementById('tm-uptime').textContent = t.uptime;
      document.getElementById('tm-ping').textContent = t.ping !== null ? `${t.ping}ms` : '—';
      document.getElementById('tm-db').className = `dot ${t.dbConnected ? 'online' : 'offline'}`;
    } catch { /* ignore */ }
  }

  async function refreshTicker() {
    if (document.hidden) return;
    const track = document.getElementById('ticker-track');
    if (!track) return;
    try {
      const res = await fetch('/api/activity');
      const items = await res.json();
      track.innerHTML = '';
      if (!items.length) {
        const span = document.createElement('span');
        span.textContent = window.LYRIX_I18N.tickerEmpty;
        track.appendChild(span);
        return;
      }
      items.forEach(i => {
        const span = document.createElement('span');
        span.textContent = `${i.icon} ${i.message}`;
        track.appendChild(span);
      });
    } catch { /* ignore */ }
  }

  refreshTelemetry();
  refreshTicker();
  setInterval(refreshTelemetry, 5000);
  setInterval(refreshTicker, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshTelemetry(); refreshTicker(); } });
})();
