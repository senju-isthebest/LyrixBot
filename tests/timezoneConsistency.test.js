const Database = require('better-sqlite3');

test("فرق SQLite localtime-UTC يساوي إزاحة Node المحلية", () => {
  const r = new Database(':memory:').prepare("SELECT datetime('now','localtime') AS l, datetime('now') AS u").get();
  const ms = (t) => Date.parse(t.replace(' ', 'T') + 'Z');
  const sqliteOffsetMin = Math.round((ms(r.l) - ms(r.u)) / 60000);
  const nodeOffsetMin = -new Date().getTimezoneOffset();
  expect({ TZ: process.env.TZ, sqliteOffsetMin }).toEqual({ TZ: process.env.TZ, sqliteOffsetMin: nodeOffsetMin });
});
