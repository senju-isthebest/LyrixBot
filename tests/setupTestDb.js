const os = require('os');
const path = require('path');

if (!process.env.DATABASE_PATH) {
  process.env.DATABASE_PATH = path.join(os.tmpdir(), `lyrix-jest-default-${process.pid}-${process.env.JEST_WORKER_ID || 0}.db`);
}
