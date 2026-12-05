const clients = new Map(); // res -> guildId

function registerClient(res, guildId) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // يمنع الـ buffering عند بعض الـ reverse proxies
  });
  res.write('retry: 3000\n\n');
  clients.set(res, String(guildId));

  return () => clients.delete(res);
}

function broadcast(event, data, guildId) {
  if (!guildId) return 0; // fail-closed: بدون سيرفر محدد ما نبث لأحد
  const target = String(guildId);
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  let sent = 0;
  for (const [res, clientGuildId] of clients) {
    if (clientGuildId !== target) continue;
    res.write(payload);
    sent++;
  }
  return sent;
}

module.exports = { registerClient, broadcast };
