const SNOWFLAKE = /^\d{17,20}$/;

function resolveMonitorChannelId(env, saved) {
  const fromEnv = String((env && env.MONITOR_CHANNEL_ID) || '').trim();
  if (fromEnv) return SNOWFLAKE.test(fromEnv) ? fromEnv : '';
  const fromSaved = String((saved && saved.channelId) || '').trim();
  return SNOWFLAKE.test(fromSaved) ? fromSaved : '';
}

module.exports = { resolveMonitorChannelId };
