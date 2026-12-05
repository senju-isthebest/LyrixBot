const { db } = require('./database');

const MAX_TIMEOUT_MS = 2_147_483_647;

const activeBonuses = new Map();
const expireTimers = new Map();

const stmtDeactivateAll = db.prepare(`
  UPDATE server_bonuses
  SET status = 'inactive'
  WHERE guild_id = ? AND status = 'active'
`);

const stmtCreate = db.prepare(`
  INSERT INTO server_bonuses (guild_id, multiplier, start_timestamp, end_timestamp, activated_by_id, status)
  VALUES (?, ?, ?, ?, ?, 'active')
`);

const stmtAllActive = db.prepare(`
  SELECT * FROM server_bonuses
  WHERE status = 'active'
  ORDER BY id ASC
`);

const stmtActiveByGuild = db.prepare(`
  SELECT * FROM server_bonuses
  WHERE guild_id = ? AND status = 'active'
  ORDER BY end_timestamp DESC, id DESC
  LIMIT 1
`);

const stmtExpire = db.prepare(`
  UPDATE server_bonuses
  SET status = 'inactive'
  WHERE id = ? AND status = 'active'
`);

function clearScheduler(guildId) {
  if (expireTimers.has(guildId)) {
    clearTimeout(expireTimers.get(guildId));
    expireTimers.delete(guildId);
  }
}

function normalizeBonus(row) {
  if (!row) return null;
  return {
    id: row.id,
    guildId: row.guild_id,
    multiplier: Number(row.multiplier),
    startTimestamp: Number(row.start_timestamp),
    endTimestamp: Number(row.end_timestamp),
    activatedById: row.activated_by_id,
    status: row.status,
  };
}

function getActiveBonus(guildId) {
  return guildId ? (activeBonuses.get(guildId) ?? null) : activeBonuses;
}

function isActive(guildId) {
  const bonus = activeBonuses.get(guildId);
  return Boolean(bonus && bonus.endTimestamp > Math.floor(Date.now() / 1000));
}

function getActiveMultiplier(guildId) {
  return isActive(guildId) ? activeBonuses.get(guildId).multiplier : 1;
}

function calculateGainedPoints(basePoints, guildId) {
  const base = Number(basePoints) || 0;
  const multiplier = getActiveMultiplier(guildId);
  const total = Math.max(0, Math.floor(base * multiplier));
  const bonus = Math.max(0, total - base);

  return { base, bonus, total };
}

function formatGainedPoints(basePoints, guildId) {
  const gained = calculateGainedPoints(basePoints, guildId);
  if (gained.bonus <= 0) return `+${gained.base}`;
  return `+${gained.base} (+${gained.bonus} Bonus)`;
}

function expireActiveBonus(guildId, { silent = false } = {}) {
  try {
    const bonus = activeBonuses.get(guildId);
    if (!bonus) return false;

    stmtExpire.run(bonus.id);
    activeBonuses.delete(guildId);
    clearScheduler(guildId);

    if (!silent) {
      console.log(`[BonusPoints] Guild ${guildId}: Multiplier automatically expired. System reverted to x1.`);
    }

    return true;
  } catch (err) {
    console.error(`[BonusPoints] Failed to expire active multiplier for guild ${guildId}:`, err);
    return false;
  }
}

function scheduleExpiration(guildId) {
  clearScheduler(guildId);
  const bonus = activeBonuses.get(guildId);
  if (!bonus) return;

  const remainingMs = (bonus.endTimestamp * 1000) - Date.now();
  if (remainingMs <= 0) {
    expireActiveBonus(guildId, { silent: true });
    return;
  }

  const timer = setTimeout(() => {
    const current = activeBonuses.get(guildId);
    if (!current) return;

    const now = Math.floor(Date.now() / 1000);
    if (current.endTimestamp <= now) {
      expireActiveBonus(guildId);
      return;
    }

    scheduleExpiration(guildId);
  }, Math.min(remainingMs, MAX_TIMEOUT_MS));

  timer.unref?.();
  expireTimers.set(guildId, timer);
}

function activateBonus({ guildId, multiplier, endTimestamp, activatedById }) {
  const startTimestamp = Math.floor(Date.now() / 1000);

  try {
    const tx = db.transaction(() => {
      stmtDeactivateAll.run(guildId);
      const result = stmtCreate.run(guildId, multiplier, startTimestamp, endTimestamp, activatedById);
      return result.lastInsertRowid;
    });

    const id = tx();
    const bonus = {
      id,
      guildId,
      multiplier: Number(multiplier),
      startTimestamp,
      endTimestamp,
      activatedById,
      status: 'active',
    };
    activeBonuses.set(guildId, bonus);
    scheduleExpiration(guildId);

    console.log(`[BonusPoints] Guild ${guildId}: Active multiplier x${bonus.multiplier} started until ${bonus.endTimestamp}.`);
    return bonus;
  } catch (err) {
    console.error(`[BonusPoints] Failed to activate multiplier for guild ${guildId}:`, err);
    throw err;
  }
}

function stopBonus(guildId) {
  try {
    stmtDeactivateAll.run(guildId);
    activeBonuses.delete(guildId);
    clearScheduler(guildId);
    console.log(`[BonusPoints] Guild ${guildId}: Active multiplier manually stopped. System reverted to x1.`);
    return true;
  } catch (err) {
    console.error(`[BonusPoints] Failed to stop multiplier for guild ${guildId}:`, err);
    throw err;
  }
}

function restoreActiveBonus() {
  try {
    const rows = stmtAllActive.all();
    let restoredCount = 0;

    for (const row of rows) {
      const restored = normalizeBonus(row);
      if (!restored) continue;

      activeBonuses.set(restored.guildId, restored);
      const remainingMs = (restored.endTimestamp * 1000) - Date.now();

      if (remainingMs <= 0) {
        expireActiveBonus(restored.guildId, { silent: true });
        console.log(`[BonusPoints] Guild ${restored.guildId}: Stored multiplier was expired during downtime.`);
      } else {
        scheduleExpiration(restored.guildId);
        const remainingMinutes = Math.ceil(remainingMs / 60_000);
        console.log(`[BonusPoints] Guild ${restored.guildId}: Active multiplier x${restored.multiplier} restored from database. Rescheduling timer for ${remainingMinutes} minutes.`);
        restoredCount++;
      }
    }

    if (restoredCount === 0) {
      console.log('[BonusPoints] No active multipliers found during startup.');
    }

    return restoredCount;
  } catch (err) {
    console.error('[BonusPoints] Startup restore failed:', err);
    activeBonuses.clear();
    for (const [, timer] of expireTimers) {
      clearTimeout(timer);
    }
    expireTimers.clear();
    return 0;
  }
}

function getStatus(guildId) {
  if (activeBonuses.has(guildId) && isActive(guildId)) {
    return activeBonuses.get(guildId);
  }

  const row = stmtActiveByGuild.get(guildId);
  const dbBonus = normalizeBonus(row);
  if (!dbBonus) return null;

  if (dbBonus.endTimestamp <= Math.floor(Date.now() / 1000)) {
    stmtExpire.run(dbBonus.id);
    activeBonuses.delete(guildId);
    clearScheduler(guildId);
    return null;
  }

  if (!activeBonuses.has(guildId)) {
    activeBonuses.set(guildId, dbBonus);
    scheduleExpiration(guildId);
  }

  return dbBonus;
}

module.exports = {
  activateBonus,
  stopBonus,
  restoreActiveBonus,
  getActiveBonus,
  getActiveMultiplier,
  getStatus,
  calculateGainedPoints,
  formatGainedPoints,
};
