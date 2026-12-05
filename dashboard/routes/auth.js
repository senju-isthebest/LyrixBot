const express = require('express');
const crypto = require('crypto');
const router = express.Router();

const { getAuthorizeUrl, exchangeCodeForToken, getMyUser, revokeToken } = require('../services/discordApi');
const { csrfProtection } = require('../middleware/csrf');
const { logError } = require('../services/errorTracking');

router.get('/discord', (req, res) => {
  const state = crypto.randomBytes(16).toString('hex');
  req.session.oauthState = state;
  res.redirect(getAuthorizeUrl(state));
});

router.get('/discord/callback', async (req, res) => {
  const { code, state } = req.query;

  if (!code || !state || state !== req.session.oauthState) {
    return res.status(400).render('errors/403', { title: 'Invalid OAuth State' });
  }
  delete req.session.oauthState;

  try {
    const tokenData = await exchangeCodeForToken(code);
    const discordUser = await getMyUser(tokenData.access_token);

    const user = {
      id: discordUser.id,
      username: discordUser.username,
      globalName: discordUser.global_name,
      avatar: discordUser.avatar
        ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.png`
        : `https://cdn.discordapp.com/embed/avatars/${Number(discordUser.discriminator || 0) % 5}.png`,
      accessToken: tokenData.access_token,
    };

    const previousLang = req.session.lang;
    await new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
    if (previousLang) req.session.lang = previousLang;
    req.session.user = user;
    await new Promise((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
    res.redirect('/servers');
  } catch (err) {
    const errorId = logError('OAuth2Callback', err);
    res.status(500).render('errors/500', { title: 'Login Failed', message: 'تعذّر تسجيل الدخول عبر ديسكورد. حاول مرة أخرى.', errorId });
  }
});

router.get('/logout', (req, res) => res.redirect('/'));

router.post('/logout', express.urlencoded({ extended: false }), csrfProtection, (req, res) => {
  const accessToken = req.session?.user?.accessToken;
  req.session.destroy(() => {
    res.clearCookie('lyrix.sid');
    res.redirect('/');
  });
  if (accessToken && typeof revokeToken === 'function') {
    Promise.resolve().then(() => revokeToken(accessToken)).catch(() => {});
  }
});

module.exports = router;
