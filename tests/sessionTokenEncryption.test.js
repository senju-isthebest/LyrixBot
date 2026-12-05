const fs = require('fs');
const path = require('path');
const { freshTestDb, cleanupTestDb } = require('./helpers/testDb');

describe('تشفير توكن OAuth في مخزن الجلسات', () => {
  let db, tmpPath, Store;
  const TOKEN = 'plain-oauth-token-ABC123';
  const sess = () => ({ cookie: { maxAge: 60000 }, user: { id: '1', accessToken: TOKEN }, csrfToken: 'x' });
  const raw = (sid) => db.db.prepare('SELECT sess FROM sessions WHERE sid = ?').get(sid)?.sess;
  const getP = (store, sid) => new Promise((res, rej) => store.get(sid, (e, s) => (e ? rej(e) : res(s))));
  const setP = (store, sid, s) => new Promise((res, rej) => store.set(sid, s, (e) => (e ? rej(e) : res())));

  beforeAll(() => { ({ db, tmpPath } = freshTestDb()); Store = require('../dashboard/services/sqliteSessionStore'); });
  afterAll(() => cleanupTestDb(tmpPath));

  test('الصف المخزّن لا يحوي التوكن الصريح، والقراءة تعيده سليماً', async () => {
    const st = new Store({ secret: 's1' });
    await setP(st, 'a', sess());
    expect(raw('a')).not.toContain(TOKEN);
    expect(raw('a')).toContain('enc:v1:');
    expect((await getP(st, 'a')).user.accessToken).toBe(TOKEN);
  });

  test('set لا يعدّل كائن الجلسة الحي', async () => {
    const st = new Store({ secret: 's1' });
    const s = sess();
    await setP(st, 'b', s);
    expect(s.user.accessToken).toBe(TOKEN);
  });

  test('جلسة قديمة بتوكن صريح تُقرأ (ترحيل شفاف) وتُشفَّر عند الحفظ التالي', async () => {
    const st = new Store({ secret: 's1' });
    db.db.prepare('INSERT INTO sessions (sid, sess, expires_at) VALUES (?,?,?)').run('legacy', JSON.stringify(sess()), Date.now() + 60000);
    const got = await getP(st, 'legacy');
    expect(got.user.accessToken).toBe(TOKEN);
    await setP(st, 'legacy', got);
    expect(raw('legacy')).not.toContain(TOKEN);
  });

  test('سر خاطئ أو تلاعب بالنص المشفّر → الجلسة تُحذف وتُعامل كغير موجودة', async () => {
    const st = new Store({ secret: 's1' });
    await setP(st, 'c', sess());
    expect(await getP(new Store({ secret: 'other' }), 'c')).toBeNull();
    expect(raw('c')).toBeUndefined();

    await setP(st, 'd', sess());
    const o = JSON.parse(raw('d'));
    o.user.accessToken = o.user.accessToken.slice(0, -2) + (o.user.accessToken.endsWith('AA') ? 'BB' : 'AA');
    db.db.prepare('UPDATE sessions SET sess = ? WHERE sid = ?').run(JSON.stringify(o), 'd');
    expect(await getP(st, 'd')).toBeNull();
  });

  test('بلا سر لا يُسرَّب توكن مشفّر كنص (يُرفض)', async () => {
    await setP(new Store({ secret: 's1' }), 'e', sess());
    expect(await getP(new Store({}), 'e')).toBeNull();
  });

  test('all() يفك التشفير ويتجاهل غير القابل للفك', async () => {
    await setP(new Store({ secret: 's1' }), 'f', sess());
    const st = new Store({ secret: 's1' });
    const list = await new Promise((r) => st.all((e, l) => r(l)));
    expect(list.find(x => x.sid === 'f').user.accessToken).toBe(TOKEN);
  });

  test('جلسة بلا توكن لا تتأثر', async () => {
    const st = new Store({ secret: 's1' });
    await setP(st, 'g', { cookie: { maxAge: 1000 }, lang: 'ar' });
    expect((await getP(st, 'g')).lang).toBe('ar');
  });

  test('server.js يمرّر SESSION_SECRET للمخزن (حارس ثابت)', () => {
    const src = fs.readFileSync(path.join(__dirname, '../dashboard/server.js'), 'utf8');
    expect(src).toMatch(/new SqliteSessionStore\(\{[^}]*secret:\s*env\.SESSION_SECRET/);
  });
});
