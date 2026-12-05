'use strict';
function installGracefulShutdown({
  client,
  closeDb,
  log = console,
  exit = process.exit,
  proc = process,
  timeoutMs = 8000,
} = {}) {
  let shuttingDown = false;

  const handler = async signal => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.log(`[Shutdown] ${signal} received, closing cleanly...`);

    const hardStop = setTimeout(() => {
      log.error('[Shutdown] timeout, forcing exit.');
      exit(1);
    }, timeoutMs);
    hardStop.unref?.();

    let code = 0;
    try { await client?.destroy?.(); } catch (err) { code = 1; log.error('[Shutdown] client.destroy failed:', err?.message); }
    try { closeDb?.(); } catch (err) { code = 1; log.error('[Shutdown] closing the database failed:', err?.message); }

    clearTimeout(hardStop);
    exit(code);
  };

  const signals = ['SIGTERM', 'SIGINT'];
  signals.forEach(sig => proc.once(sig, () => handler(sig)));
  return { handler };
}

module.exports = { installGracefulShutdown };
