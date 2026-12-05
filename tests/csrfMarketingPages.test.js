const express = require('express');
const session = require('express-session');
const { csrfTokenMiddleware } = require('../dashboard/middleware/csrf');

function app() {
  const a = express();
  a.use(session({ name: 'lyrix.sid', secret: 'test', resave: false, saveUninitialized: false }));
  a.use(csrfTokenMiddleware);
  a.get('/seed', (req, res) => { req.session.user = { id: '1' }; res.send('seeded'); });
  a.use((req, res) => res.send(`token:${res.locals.csrfToken}`));
  return a;
}
const listen = a => new Promise(r => { const server = a.listen(0, () => r({ server, base: `http://127.0.0.1:${server.address().port}` })); });

describe('CSRF token على صفحات التسويق', () => {
  let s;
  beforeAll(async () => { s = await listen(app()); });
  afterAll(() => new Promise(r => s.server.close(r)));

  test.each(['/', '/about', '/commands', '/ar', '/features/moderation', '/privacy', '/terms', '/contact'])(
    'زائر جديد على %s: لا Set-Cookie ولا توكن', async p => {
      const res = await fetch(s.base + p);
      expect(res.headers.get('set-cookie')).toBeNull();
      expect(await res.text()).toBe('token:');
    });

  test('صفحة غير تسويقية (/appeal) تنشئ الجلسة والتوكن كما قبل', async () => {
    const res = await fetch(s.base + '/appeal');
    expect(res.headers.get('set-cookie')).toMatch(/lyrix\.sid=/);
    expect(await res.text()).toMatch(/^token:[a-f0-9]{48}$/);
  });

  test('POST على مسار تسويقي لا يُعفى', async () => {
    const res = await fetch(s.base + '/commands', { method: 'POST' });
    expect(res.headers.get('set-cookie')).toMatch(/lyrix\.sid=/);
  });

  test('زائر عنده جلسة فعلية (مسجّل دخول) يحصل على توكن حتى في /commands', async () => {
    const seed = await fetch(s.base + '/seed');
    const cookie = seed.headers.get('set-cookie').split(';')[0];
    const res = await fetch(s.base + '/commands', { headers: { cookie } });
    expect(await res.text()).toMatch(/^token:[a-f0-9]{48}$/);
  });
});
