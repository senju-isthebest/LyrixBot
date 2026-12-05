const fs = require('fs');
const path = require('path');
const { resolveMonitorChannelId } = require('../utils/monitorChannel');

describe('resolveMonitorChannelId', () => {
  test('متغير البيئة يتقدّم على الملف المحفوظ', () => {
    expect(resolveMonitorChannelId({ MONITOR_CHANNEL_ID: '111111111111111111' }, { channelId: '222222222222222222' })).toBe('111111111111111111');
  });
  test('بدون env: القناة المحفوظة (حفظ سلوك النشر الحالي)', () => {
    expect(resolveMonitorChannelId({}, { channelId: '222222222222222222' })).toBe('222222222222222222');
  });
  test('لا env ولا ملف: معطّلة (نشر جديد لا يكتب بقناة أحد)', () => {
    expect(resolveMonitorChannelId({}, null)).toBe('');
    expect(resolveMonitorChannelId({}, {})).toBe('');
  });
  test('قيمة غير صالحة (ليست snowflake) مرفوضة، ولا تسقط للملف عند وجود env خاطئ', () => {
    expect(resolveMonitorChannelId({ MONITOR_CHANNEL_ID: 'abc' }, { channelId: '222222222222222222' })).toBe('');
    expect(resolveMonitorChannelId({}, { channelId: 'nope' })).toBe('');
  });
  test('ready.js لا يحتوي أي snowflake مكتوب يدوياً لقناة المراقبة', () => {
    const src = fs.readFileSync(path.join(__dirname, '../events/ready.js'), 'utf8');
    expect(src).not.toMatch(/MONITOR_CHANNEL_ID\s*=\s*['"]\d+['"]/);
  });
});
