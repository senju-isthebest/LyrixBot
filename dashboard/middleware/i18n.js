const fs = require('fs');
const path = require('path');
const { SUPPORTED_CODES, DEFAULT_LANGUAGE, isSupported, isRtl, languageNames, matchAcceptLanguage } = require('../../utils/languages');

const SUPPORTED = SUPPORTED_CODES;
const NAMES = languageNames();

const dictionaries = {};
for (const lang of SUPPORTED) {
  const file = path.join(__dirname, '..', 'locales', `${lang}.json`);
  dictionaries[lang] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

function translate(lang, key, vars) {
  const text = dictionaries[lang]?.[key] ?? dictionaries[DEFAULT_LANGUAGE][key] ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k]))) : text;
}

function i18nMiddleware(req, res, next) {
  let lang = req.query.lang;
  if (isSupported(lang)) {
    req.session.lang = lang;
  } else {
    lang = req.session?.lang || matchAcceptLanguage(req.headers?.['accept-language']) || DEFAULT_LANGUAGE;
  }
  if (!isSupported(lang)) lang = DEFAULT_LANGUAGE;

  req.lang = lang;
  res.locals.lang = lang;
  res.locals.dir = isRtl(lang) ? 'rtl' : 'ltr';
  res.locals.supportedLangs = SUPPORTED;
  res.locals.languageNames = NAMES;
  res.locals.t = (key, vars) => translate(lang, key, vars);

  next();
}

module.exports = { i18nMiddleware, SUPPORTED, translate };
