const { getDmPreference, setDmPreference } = require('./database');

async function sendIfEnabled(user, guildId, payload) {
  try {
    if (!getDmPreference(user.id, guildId)) return false;
    await user.send(payload);
    return true;
  } catch {
    return false;
  }
}

module.exports = { sendIfEnabled, getDmPreference, setDmPreference };
