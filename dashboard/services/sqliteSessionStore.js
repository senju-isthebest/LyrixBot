const session = require('express-session');
const { db } = require('../../utils/database'); // نفس الاتصال (WAL) المستخدم في كل مكان
const { encryptToken, decryptToken } = require('./sessionCrypto');

const DAY_MS = 24 * 60 * 60 * 1000;

class SqliteSessionStore extends session.Store {
  constructor(options = {}) {
    super(options);
    this.ttlMs = options.ttlMs || 7 * DAY_MS;
    this.secret = options.secret || null;
    this._cleanupExpired();
    // تنظيف دوري للجلسات المنتهية كل ساعة
    this._cleanupTimer = setInterval(() => this._cleanupExpired(), 60 * 60 * 1000);
    this._cleanupTimer.unref?.();
  }

  /** نسخة للتخزين: توكن OAuth مشفّر (لا نعدّل كائن الجلسة الحي). */
  _seal(sessionData) {
    const token = sessionData?.user?.accessToken;
    if (!this.secret || !token) return sessionData;
    return { ...sessionData, user: { ...sessionData.user, accessToken: encryptToken(token, this.secret) } };
  }

  _unseal(sessionData) {
    const token = sessionData?.user?.accessToken;
    if (!token) return sessionData;
    if (!this.secret) return String(token).startsWith('enc:v1:') ? null : sessionData;
    const plain = decryptToken(token, this.secret);
    if (plain === null) return null;
    return { ...sessionData, user: { ...sessionData.user, accessToken: plain } };
  }

  _cleanupExpired() {
    try {
      db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    } catch (err) {
      console.error('[SqliteSessionStore] فشل تنظيف الجلسات المنتهية:', err.message);
    }
  }

  get(sid, cb) {
    try {
      const row = db.prepare('SELECT sess, expires_at FROM sessions WHERE sid = ?').get(sid);
      if (!row) return cb(null, null);
      if (row.expires_at < Date.now()) {
        db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid);
        return cb(null, null);
      }
      const sess = this._unseal(JSON.parse(row.sess));
      if (!sess) { db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid); return cb(null, null); }
      cb(null, sess);
    } catch (err) {
      cb(err);
    }
  }

  set(sid, sessionData, cb) {
    try {
      const maxAge = sessionData.cookie?.maxAge || this.ttlMs;
      const expiresAt = Date.now() + maxAge;
      db.prepare(`
        INSERT INTO sessions (sid, sess, expires_at) VALUES (?, ?, ?)
        ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires_at = excluded.expires_at
      `).run(sid, JSON.stringify(this._seal(sessionData)), expiresAt);
      cb?.(null);
    } catch (err) {
      cb?.(err);
    }
  }

  destroy(sid, cb) {
    try {
      db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid);
      cb?.(null);
    } catch (err) {
      cb?.(err);
    }
  }

  touch(sid, sessionData, cb) {
    try {
      const maxAge = sessionData.cookie?.maxAge || this.ttlMs;
      const expiresAt = Date.now() + maxAge;
      db.prepare('UPDATE sessions SET expires_at = ? WHERE sid = ?').run(expiresAt, sid);
      cb?.(null);
    } catch (err) {
      cb?.(err);
    }
  }

  all(cb) {
    try {
      const rows = db.prepare('SELECT sid, sess FROM sessions WHERE expires_at >= ?').all(Date.now());
      const out = [];
      for (const r of rows) {
        const sess = this._unseal(JSON.parse(r.sess));
        if (sess) out.push({ ...sess, sid: r.sid });
      }
      cb(null, out);
    } catch (err) {
      cb(err);
    }
  }

  length(cb) {
    try {
      const row = db.prepare('SELECT COUNT(*) AS c FROM sessions WHERE expires_at >= ?').get(Date.now());
      cb(null, row.c);
    } catch (err) {
      cb(err);
    }
  }

  clear(cb) {
    try {
      db.prepare('DELETE FROM sessions').run();
      cb?.(null);
    } catch (err) {
      cb?.(err);
    }
  }
}

module.exports = SqliteSessionStore;
