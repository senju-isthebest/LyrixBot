const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');

function run(mode) {
  const tmpDb = path.join(os.tmpdir(), `lyrix-dash-test-${crypto.randomBytes(6).toString('hex')}.db`);
  const serverPath = path.join(__dirname, '../dashboard/server.js');
  const script = `
    process.env.DATABASE_PATH = ${JSON.stringify(tmpDb)};
    process.env.PORT = '0';
    process.env.SESSION_SECRET = 'test-secret';
    require(${JSON.stringify(serverPath)});
    setTimeout(() => {
      if (${JSON.stringify(mode)} === 'throw') {
        setImmediate(() => { throw new Error('BOOM_UNCAUGHT'); });
      } else {
        Promise.reject(new Error('BOOM_REJECTION'));
      }
    }, 1200);
    setInterval(() => console.log('STILL_ALIVE_MARKER'), 400).unref();
  `;
  const child = spawn(process.execPath, ['-e', script], { cwd: path.join(__dirname, '..') });
  let buf = '';
  child.stdout.on('data', d => { buf += d.toString(); });
  child.stderr.on('data', d => { buf += d.toString(); });
  return { child, tmpDb, getBuf: () => buf };
}

function waitFor(getBuf, pattern, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const iv = setInterval(() => {
      if (pattern.test(getBuf())) { clearInterval(iv); resolve(); }
      else if (Date.now() - start > timeoutMs) { clearInterval(iv); reject(new Error(`timeout waiting for ${pattern}\n--- output so far ---\n${getBuf()}`)); }
    }, 50);
  });
}

function cleanup(tmpDb) {
  for (const suf of ['', '-wal', '-shm']) { try { fs.unlinkSync(tmpDb + suf); } catch { /* already gone */ } }
}

describe.each([
  ['uncaughtException', 'throw', 'BOOM_UNCAUGHT'],
  ['unhandledRejection', 'reject', 'BOOM_REJECTION'],
])('عملية اللوحة تنجو من %s حقيقي', (label, mode, marker) => {
  jest.setTimeout(20000);
  let child, tmpDb, getBuf;

  afterEach(() => { if (child && child.exitCode === null) child.kill(); cleanup(tmpDb); });

  test(`${label}: يُسجَّل عبر logError (ERR-...) وتستمر العملية حيّة بعده`, async () => {
    ({ child, tmpDb, getBuf } = run(mode));

    await waitFor(getBuf, /STILL_ALIVE_MARKER/);
    expect(child.exitCode).toBeNull();

    await waitFor(getBuf, new RegExp(marker));
    await waitFor(getBuf, /\[ERR-[0-9a-f]{8}\]/);

    const before = (getBuf().match(/STILL_ALIVE_MARKER/g) || []).length;
    await new Promise(r => setTimeout(r, 900));
    const after = (getBuf().match(/STILL_ALIVE_MARKER/g) || []).length;
    expect(after).toBeGreaterThan(before);
    expect(child.exitCode).toBeNull();
  });
});
