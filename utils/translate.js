const { fetch } = require('undici');

const FLAG_TO_LANG = {
  '🇺🇸': 'en', '🇬🇧': 'en', '🇸🇦': 'ar', '🇪🇬': 'ar', '🇫🇷': 'fr', '🇩🇪': 'de',
  '🇪🇸': 'es', '🇮🇹': 'it', '🇷🇺': 'ru', '🇹🇷': 'tr', '🇯🇵': 'ja', '🇰🇷': 'ko',
  '🇨🇳': 'zh-CN', '🇮🇳': 'hi', '🇵🇹': 'pt', '🇳🇱': 'nl', '🇮🇩': 'id',
};

async function translateText(text, targetLang, sourceLang = 'auto') {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sourceLang}&tl=${targetLang}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Translate request failed: ${res.status}`);

  const data = await res.json();
  const translated = data[0].map(chunk => chunk[0]).join('');
  const detectedSourceLang = data[2] || sourceLang;
  return { translated, detectedSourceLang };
}

function getLangFromFlag(emojiName) {
  return FLAG_TO_LANG[emojiName] || null;
}

module.exports = { translateText, getLangFromFlag, FLAG_TO_LANG };
