'use strict';
const { EventEmitter } = require('events');
const { installGracefulShutdown } = require('../utils/gracefulShutdown');

const tick = () => new Promise(r => setImmediate(r));
function setup(over = {}) {
  const proc = new EventEmitter();
  const log = { log: jest.fn(), error: jest.fn() };
  const exit = jest.fn();
  const client = { destroy: jest.fn(async () => {}) };
  const closeDb = jest.fn();
  installGracefulShutdown({ client, closeDb, log, exit, proc, ...over });
  return { proc, log, exit, client, closeDb };
}

test('SIGTERM: يفصل ديسكورد ثم يغلق القاعدة ثم يخرج بكود 0', async () => {
  const s = setup();
  s.proc.emit('SIGTERM'); await tick();
  expect(s.client.destroy).toHaveBeenCalledTimes(1);
  expect(s.closeDb).toHaveBeenCalledTimes(1);
  expect(s.exit).toHaveBeenCalledWith(0);
});

test('SIGINT يعمل مثله، والإشارة المكررة لا تعيد الإغلاق', async () => {
  const s = setup();
  s.proc.emit('SIGINT'); s.proc.emit('SIGTERM'); await tick();
  expect(s.client.destroy).toHaveBeenCalledTimes(1);
  expect(s.exit).toHaveBeenCalledTimes(1);
});

test('فشل destroy لا يمنع إغلاق القاعدة، والخروج بكود 1', async () => {
  const s = setup({ client: { destroy: jest.fn(async () => { throw new Error('boom'); }) } });
  s.proc.emit('SIGTERM'); await tick();
  expect(s.closeDb).toHaveBeenCalled();
  expect(s.exit).toHaveBeenCalledWith(1);
});

test('فشل إغلاق القاعدة يعطي كود 1 ولا يعلّق', async () => {
  const s = setup({ closeDb: jest.fn(() => { throw new Error('db'); }) });
  s.proc.emit('SIGTERM'); await tick();
  expect(s.exit).toHaveBeenCalledWith(1);
});

test('لو علّق destroy: مهلة صارمة تخرج بكود 1', async () => {
  jest.useFakeTimers();
  try {
    const s = setup({ client: { destroy: () => new Promise(() => {}) }, timeoutMs: 5000 });
    s.proc.emit('SIGTERM');
    await jest.advanceTimersByTimeAsync(5001);
    expect(s.exit).toHaveBeenCalledWith(1);
  } finally { jest.useRealTimers(); }
});

test('يعمل بلا client أو closeDb (لا يرمي)', async () => {
  const proc = new EventEmitter(); const exit = jest.fn();
  installGracefulShutdown({ log: { log() {}, error() {} }, exit, proc });
  proc.emit('SIGTERM'); await tick();
  expect(exit).toHaveBeenCalledWith(0);
});
