const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');

function freshTestDb() {
  const tmpPath = path.join(os.tmpdir(), `lyrix-test-${crypto.randomBytes(8).toString('hex')}.db`);
  process.env.DATABASE_PATH = tmpPath;

  jest.resetModules();
  // eslint-disable-next-line global-require
  const db = require('../../utils/database');

  return { db, tmpPath };
}

function cleanupTestDb(tmpPath) {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(tmpPath + suffix); } catch { }
  }
}

module.exports = { freshTestDb, cleanupTestDb };
