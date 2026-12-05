const { db } = require('../database');

db.exec(`
  CREATE TABLE IF NOT EXISTS tracking_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tracking_msgs (
    message_id TEXT PRIMARY KEY,
    counted_at INTEGER NOT NULL
  );
`);

const stmtMetaGet    = db.prepare('SELECT value FROM tracking_meta WHERE key = ?');
const stmtMetaSet    = db.prepare('INSERT OR REPLACE INTO tracking_meta (key, value) VALUES (?, ?)');
const stmtMsgExists  = db.prepare('SELECT 1 FROM tracking_msgs WHERE message_id = ?');
const stmtMsgInsert  = db.prepare('INSERT OR IGNORE INTO tracking_msgs (message_id, counted_at) VALUES (?, ?)');
const stmtMsgPrune   = db.prepare('DELETE FROM tracking_msgs WHERE counted_at < ?');

/** @returns {string|null} */
function getMeta(key) {
  const row = stmtMetaGet.get(key);
  return row ? row.value : null;
}

/** @param {string} key @param {string|number} value */
function setMeta(key, value) {
  stmtMetaSet.run(key, String(value));
}

function getLastOnline()          { const v = getMeta('lastOnline');          return v ? parseInt(v) : null; }
function setLastOnline(ts)        { setMeta('lastOnline', String(ts)); }

/** Per-channel checkpoint: last processed message ID */
function getCheckpoint(channelId) { return getMeta(`checkpoint_${channelId}`); }
function setCheckpoint(channelId, messageId) { setMeta(`checkpoint_${channelId}`, messageId); }

function isCounted(messageId) {
  return !!stmtMsgExists.get(messageId);
}

function markCounted(messageId) {
  const info = stmtMsgInsert.run(messageId, Date.now());
  return info.changes > 0; // true = newly inserted, false = duplicate
}

function pruneOldMessages() {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  stmtMsgPrune.run(cutoff);
}

function disableAutoRecovery() {
  const { db } = require('../database');
  db.prepare("INSERT OR REPLACE INTO islamic_settings (key, value) VALUES ('auto_recovery_status', ?)")
    .run(JSON.stringify('disabled'));
}

module.exports = {
  getMeta, setMeta,
  getLastOnline, setLastOnline,
  getCheckpoint, setCheckpoint,
  isCounted, markCounted,
  pruneOldMessages,
  disableAutoRecovery,
};
