jest.mock('../utils/tracking/dmLogger', () => ({ logJobDown: jest.fn(), logJobRecovered: jest.fn() }));
jest.mock('../utils/database', () => ({
  recordJobSuccess: jest.fn(), recordJobFailure: jest.fn(() => 1), markJobAlertSent: jest.fn(() => true), getAllJobHealth: jest.fn(() => []),
}));
const dm = require('../utils/tracking/dmLogger');
const jh = require('../utils/jobHealth');

beforeEach(() => { jh._resetStallState(); dm.logJobDown.mockClear(); });

test('تشغيل عالق (promise لا يُحسم) يُنبَّه عنه مرة واحدة فقط', () => {
  jh.runJob('Hung', {}, () => new Promise(() => {}));
  const later = Date.now() + jh.STALL_IN_FLIGHT_MS + 1000;
  expect(jh.checkStalledJobs({}, later)).toEqual(['Hung']);
  expect(jh.checkStalledJobs({}, later + 60000)).toEqual([]);
  expect(dm.logJobDown).toHaveBeenCalledTimes(1);
  expect(dm.logJobDown.mock.calls[0][1].error).toMatch(/^STALLED:/);
});

test('مهمة سليمة قيد التشغيل لفترة قصيرة لا تُنبَّه', async () => {
  await jh.runJob('Ok', {}, async () => {});
  expect(jh.checkStalledJobs({}, Date.now() + 1000)).toEqual([]);
});

test('interval ميت: مهمة بفترة متعلَّمة قصيرة لم تبدأ منذ زمن طويل تُنبَّه', async () => {
  const realNow = Date.now;
  let t = 1_000_000;
  Date.now = () => t;
  try {
    await jh.runJob('Tick', {}, async () => {});
    t += 30_000; await jh.runJob('Tick', {}, async () => {});
    t += 6 * 60_000; // أكثر من 5 دقائق بلا بدء (≥ 10× فترة 30s)
    expect(jh.checkStalledJobs({}, t)).toEqual(['Tick']);
  } finally { Date.now = realNow; }
});

test('مهمة بدأت مرة واحدة فقط (فترة غير معروفة) لا تُنبَّه كمفقودة', async () => {
  await jh.runJob('Once', {}, async () => {});
  expect(jh.checkStalledJobs({}, Date.now() + 24 * 3600_000)).toEqual([]);
});

test('بعد انتهاء التشغيل العالق يُسمح بتنبيه جديد لاحقاً', async () => {
  let release; 
  const p = jh.runJob('Slow', {}, () => new Promise(r => { release = r; }));
  const later = Date.now() + jh.STALL_IN_FLIGHT_MS + 1000;
  expect(jh.checkStalledJobs({}, later)).toEqual(['Slow']);
  release(); await p;
  jh.runJob('Slow', {}, () => new Promise(() => {}));
  expect(jh.checkStalledJobs({}, Date.now() + jh.STALL_IN_FLIGHT_MS + 1000)).toEqual(['Slow']);
});
