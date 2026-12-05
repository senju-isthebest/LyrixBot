const INVISIBLE = /[​-‏‪-‮⁠-⁤﻿­]/g;
const ARABIC_MARKS = /[ً-ٰٟۖ-ۭـ]/g; // تشكيل + علامات قرآنية + تطويل
const MAX_CONTENT = 4000; // سقف لكلفة التطبيع/المطابقة (رسائل ديسكورد ≤ 4000 للنيترو)

function normalizeForMatch(text) {
  return String(text ?? '')
    .slice(0, MAX_CONTENT)
    .normalize('NFKC')
    .toLowerCase()
    .replace(INVISIBLE, '')
    .replace(ARABIC_MARKS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function matchesWord(normalizedText, normalizedWord, mode = 'contains') {
  if (!normalizedWord) return false;
  if (mode !== 'whole') return normalizedText.includes(normalizedWord);
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegex(normalizedWord)}(?![\\p{L}\\p{N}_])`, 'u').test(normalizedText);
}

module.exports = { normalizeForMatch, matchesWord, MAX_CONTENT };
