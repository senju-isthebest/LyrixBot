const { recordJobSuccess, recordJobFailure, markJobAlertSent, getAllJobHealth } = require('./database');
const { logJobDown, logJobRecovered } = require('./tracking/dmLogger');

const ALERT_THRESHOLD = 3; // عدد الأعطال المتتالية قبل ما نزعج الأونر

const STALL_IN_FLIGHT_MS = 15 * 60_000;
const STALL_MISSED_FACTOR = 10;
const STALL_MISSED_MIN_MS = 5 * 60_000; // ولا ننبّه لمهام أسرع من هذا قبل مرور 5 دقائق على الأقل
const _state = new Map(); // jobName -> { lastStart, lastEnd, inFlight, minGap, alerted }

function _touchStart(jobName, now) {
  const st = _state.get(jobName) || { lastStart: 0, lastEnd: 0, inFlight: 0, minGap: Infinity, alerted: false };
  if (st.lastStart) st.minGap = Math.min(st.minGap, now - st.lastStart);
  st.lastStart = now; st.inFlight += 1;
  _state.set(jobName, st);
  return st;
}
function _touchEnd(jobName, now) {
  const st = _state.get(jobName);
  if (!st) return;
  st.inFlight = Math.max(0, st.inFlight - 1);
  st.lastEnd = now;
  if (st.inFlight === 0) st.alerted = false;
}

function checkStalledJobs(client, now = Date.now()) {
  const alerted = [];
  for (const [jobName, st] of _state) {
    if (st.alerted) continue;
    let reason = null;
    if (st.inFlight > 0 && st.lastStart && now - st.lastStart > STALL_IN_FLIGHT_MS) {
      reason = `تشغيل عالق منذ ${Math.round((now - st.lastStart) / 60000)} دقيقة بلا انتهاء`;
    } else if (st.inFlight === 0 && Number.isFinite(st.minGap) && st.lastStart) {
      const limit = Math.max(STALL_MISSED_MIN_MS, st.minGap * STALL_MISSED_FACTOR);
      if (now - st.lastStart > limit) reason = `لم تبدأ منذ ${Math.round((now - st.lastStart) / 60000)} دقيقة (فترتها المعتادة ~${Math.round(st.minGap / 1000)} ثانية)`;
    }
    if (reason) {
      st.alerted = true;
      alerted.push(jobName);
      try { logJobDown(client, { jobName, error: `STALLED: ${reason}`, consecutiveFailures: 0 }); } catch { /* best-effort */ }
    }
  }
  return alerted;
}
function _resetStallState() { _state.clear(); }

async function runJob(jobName, client, fn) {
  _touchStart(jobName, Date.now());
  try {
    await fn();

    const wasAlerted = getAllJobHealth().find(j => j.job_name === jobName)?.alert_sent === 1;
    recordJobSuccess(jobName);
    _touchEnd(jobName, Date.now());
    if (wasAlerted) {
      logJobRecovered(client, { jobName });
    }
  } catch (err) {
    _touchEnd(jobName, Date.now());
    console.error(`[${jobName}]`, err.message || err);
    const consecutiveFailures = recordJobFailure(jobName, err.message || String(err));

    if (consecutiveFailures >= ALERT_THRESHOLD) {
      const shouldAlert = markJobAlertSent(jobName);
      if (shouldAlert) {
        logJobDown(client, { jobName, error: err.message || String(err), consecutiveFailures });
      }
    }
  }
}

module.exports = { runJob, checkStalledJobs, _resetStallState, STALL_IN_FLIGHT_MS };
