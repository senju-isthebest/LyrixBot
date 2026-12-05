'use strict';
const {
  getMemberFlowByDay, getModCasesByDay, getModCaseCountsByModerator, getDailyActivityBetween, getWeeklyDigestStats,
} = require('./database');

const RANGES = [7, 30, 90];
const pad = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtStamp = (d) => `${fmtDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

function normalizeRange(raw) {
  const n = parseInt(raw, 10);
  return RANGES.includes(n) ? n : 30;
}

function buildWindows(days, now = new Date()) {
  const endDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1); // بداية الغد
  const startDay = new Date(endDay); startDay.setDate(startDay.getDate() - days);
  const prevStart = new Date(startDay); prevStart.setDate(prevStart.getDate() - days);
  const dayList = [];
  for (let i = 0; i < days; i++) { const d = new Date(startDay); d.setDate(d.getDate() + i); dayList.push(fmtDate(d)); }
  return {
    days, dayList, endDate: fmtDate(endDay),
    current: { from: fmtStamp(startDay), to: fmtStamp(endDay) },
    previous: { from: fmtStamp(prevStart), to: fmtStamp(startDay) },
  };
}

/** تغيّر نسبي: null لو لا أساس للمقارنة (السابق صفر). */
function pctChange(cur, prev) {
  if (!prev) return cur ? null : 0;
  return Math.round(((cur - prev) / prev) * 100);
}

function retentionPct({ joinedMembers, earlyLeavers }) {
  if (!joinedMembers) return null;
  return Math.round(((joinedMembers - Math.min(earlyLeavers, joinedMembers)) / joinedMembers) * 100);
}

function seriesFromRows(rows, dayList, pick) {
  const map = new Map();
  for (const r of rows) { const k = pick(r); if (k) map.set(r.day, (map.get(r.day) || 0) + r.c); }
  return dayList.map(d => map.get(d) || 0);
}

/** كل بيانات صفحة التحليلات للسيرفر. */
function getAnalytics(guildId, rangeDays, now = new Date()) {
  const w = buildWindows(rangeDays, now);
  const flow = getMemberFlowByDay(guildId, w.current.from, w.current.to);
  const joinsByDay = seriesFromRows(flow, w.dayList, r => r.event_type === 'member_join');
  const leavesByDay = seriesFromRows(flow, w.dayList, r => r.event_type === 'member_leave');
  let run = 0;
  const cumulativeNet = joinsByDay.map((j, i) => (run += j - leavesByDay[i]));

  const cases = getModCasesByDay(guildId, w.current.from, w.current.to);
  const casesByDay = seriesFromRows(cases, w.dayList, () => true);

  const act = getDailyActivityBetween(guildId, w.dayList[0], w.endDate);
  const actMap = new Map(act.map(a => [a.date, a]));
  const messagesByDay = w.dayList.map(d => actMap.get(d)?.message_count || 0);
  const voiceByDay = w.dayList.map(d => actMap.get(d)?.voice_minutes || 0);

  const cur = getWeeklyDigestStats(guildId, w.current.from, w.current.to);
  const prev = getWeeklyDigestStats(guildId, w.previous.from, w.previous.to);
  const activeDays = messagesByDay.filter(n => n > 0).length;

  const metrics = [
    ['joins', cur.joins, prev.joins],
    ['leaves', cur.leaves, prev.leaves],
    ['net', cur.joins - cur.leaves, prev.joins - prev.leaves],
    ['messages', cur.messages, prev.messages],
    ['voiceMinutes', cur.voiceMinutes, prev.voiceMinutes],
    ['ticketsOpened', cur.ticketsOpened, prev.ticketsOpened],
    ['ticketsClosed', cur.ticketsClosed, prev.ticketsClosed],
    ['modCases', cur.modCases, prev.modCases],
  ].map(([key, c, p]) => ({ key, current: c, previous: p, change: pctChange(c, p) }));

  return {
    window: w, joinsByDay, leavesByDay, cumulativeNet, casesByDay, messagesByDay, voiceByDay,
    comparison: metrics,
    retention: { current: retentionPct(cur), previous: retentionPct(prev) },
    engagement: {
      avgMessagesPerDay: Math.round(cur.messages / rangeDays),
      activeDays, activeDaysPct: Math.round((activeDays / rangeDays) * 100),
      messagesPerNewMember: cur.joinedMembers ? Math.round(cur.messages / cur.joinedMembers) : null,
    },
    staff: getModCaseCountsByModerator(guildId, w.current.from, w.current.to, 15),
  };
}

module.exports = { RANGES, normalizeRange, buildWindows, pctChange, retentionPct, getAnalytics };
