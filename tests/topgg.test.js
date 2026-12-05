'use strict';
const { postStats, startTopggStats, API_BASE, POST_INTERVAL_MS } = require('../utils/topgg');

const client = (size = 42, id = '123456789012345678') => ({ user: { id }, guilds: { cache: { size } } });
const ok = () => jest.fn(async () => ({ status: 200 }));

describe('postStats', () => {
  test('بدون TOPGG_TOKEN: يتخطى ولا يطلب شيئًا', async () => {
    const request = ok();
    expect(await postStats(client(), { request, env: {} })).toEqual({ skipped: 'no-token' });
    expect(request).not.toHaveBeenCalled();
  });
  test('قبل جاهزية البوت أو بلا عدد: يتخطى', async () => {
    const request = ok();
    expect(await postStats({ user: null }, { request, env: { TOPGG_TOKEN: 't' } })).toEqual({ skipped: 'not-ready' });
    expect(await postStats({ user: { id: '1' }, guilds: {} }, { request, env: { TOPGG_TOKEN: 't' } })).toEqual({ skipped: 'no-guild-count' });
    expect(request).not.toHaveBeenCalled();
  });
  test('الطلب الصحيح: العنوان والترويسة (بلا Bearer) والجسم', async () => {
    const request = ok();
    const r = await postStats(client(7), { request, env: { TOPGG_TOKEN: '  secret-token  ' } });
    expect(r).toEqual({ ok: true, serverCount: 7, status: 200 });
    const [url, opts, safeOpts] = request.mock.calls[0];
    expect(url).toBe(`${API_BASE}/123456789012345678/stats`);
    expect(url.startsWith('https://top.gg/api/bots/')).toBe(true);
    expect(opts.method).toBe('POST');
    expect(opts.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'secret-token' });
    expect(JSON.parse(opts.body)).toEqual({ server_count: 7 });
    expect(safeOpts.timeoutMs).toBeLessThanOrEqual(10_000);
  });
  test('رد غير ناجح يرجع ok:false مع الحالة', async () => {
    const request = jest.fn(async () => ({ status: 401 }));
    expect(await postStats(client(), { request, env: { TOPGG_TOKEN: 't' } })).toEqual({ ok: false, status: 401 });
  });
});

describe('startTopggStats', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const logger = () => ({ log: jest.fn(), warn: jest.fn() });

  test('غير مفعّل بلا توكن', () => {
    expect(startTopggStats(client(), { request: ok(), env: {}, log: logger() })).toBeNull();
  });
  test('أول نشر بعد دقيقة ثم كل 30 دقيقة، ويتوقف عند stop()', async () => {
    const request = ok(); const log = logger();
    const h = startTopggStats(client(), { request, env: { TOPGG_TOKEN: 't' }, log });
    await jest.advanceTimersByTimeAsync(59_000); expect(request).toHaveBeenCalledTimes(0);
    await jest.advanceTimersByTimeAsync(2_000);  expect(request).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(POST_INTERVAL_MS); expect(request).toHaveBeenCalledTimes(2);
    expect(log.log).toHaveBeenCalledTimes(1); // الإعلان مرة واحدة فقط
    h.stop();
    await jest.advanceTimersByTimeAsync(POST_INTERVAL_MS * 2); expect(request).toHaveBeenCalledTimes(2);
  });
  test('الفشل المتكرر لا يغرق اللوج، ولا يتسرب التوكن أبدًا', async () => {
    const request = jest.fn(async () => { throw new Error('network down'); }); const log = logger();
    const h = startTopggStats(client(), { request, env: { TOPGG_TOKEN: 'TOP-SECRET-123' }, log });
    for (let i = 0; i < 5; i++) await h.tick();
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify([log.log.mock.calls, log.warn.mock.calls])).not.toContain('TOP-SECRET-123');
    h.stop();
  });
});
