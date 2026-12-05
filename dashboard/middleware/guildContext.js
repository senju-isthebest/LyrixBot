const env = require('../config/env');

function resolveGuildContext(req, res, next) {
  req.guildId = req.session?.activeGuildId || env.DISCORD_GUILD_ID;
  next();
}

module.exports = { resolveGuildContext };
