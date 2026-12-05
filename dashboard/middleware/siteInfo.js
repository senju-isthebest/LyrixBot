const env = require('../config/env');

function siteInfoMiddleware(req, res, next) {
  const clientId = env.DISCORD_CLIENT_ID || '';
  res.locals.baseUrl = env.BASE_URL;
  res.locals.clientId = clientId;
  res.locals.supportUrl = process.env.SUPPORT_URL || '';
  res.locals.inviteUrl = clientId
    ? `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(clientId)}`
    : '';
  next();
}

module.exports = { siteInfoMiddleware };
