const { getAutoResponses } = require('./database');

// Map<guildId, Array<{id, trigger, response, match_type}>>
const cache = new Map();

function refreshAutoResponseCache(guildId) {
  cache.set(guildId, getAutoResponses(guildId));
}

function getCached(guildId) {
  if (!cache.has(guildId)) refreshAutoResponseCache(guildId);
  return cache.get(guildId) || [];
}

function findMatchingResponse(guildId, content) {
  const responses = getCached(guildId);
  if (responses.length === 0) return null;

  const lowerContent = content.toLowerCase();
  for (const r of responses) {
    if (r.match_type === 'exact') {
      if (lowerContent === r.trigger) return r;
    } else {
      if (lowerContent.includes(r.trigger)) return r;
    }
  }
  return null;
}

module.exports = { refreshAutoResponseCache, findMatchingResponse };
