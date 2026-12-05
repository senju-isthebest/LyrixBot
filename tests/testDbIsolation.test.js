const os = require('os');
const path = require('path');

const REAL_DB = path.resolve(__dirname, '..', 'data.db');

test('DATABASE_PATH مضبوط تحت Jest ولا يشير إلى data.db الحقيقي', () => {
  expect(process.env.DATABASE_PATH).toBeTruthy();
  expect(path.resolve(process.env.DATABASE_PATH)).not.toBe(REAL_DB);
  expect(path.resolve(process.env.DATABASE_PATH).startsWith(os.tmpdir())).toBe(true);
});

test('require مباشر لـ database.js (بدون freshTestDb) يفتح قاعدة مؤقتة لا data.db الحقيقي', () => {
  jest.isolateModules(() => {
    const db = require('../utils/database');
    expect(path.resolve(db.db.name)).not.toBe(REAL_DB);
    expect(path.resolve(db.db.name).startsWith(os.tmpdir())).toBe(true);
  });
});
