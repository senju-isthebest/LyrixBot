'use strict';
const RULE_TYPES = {
  banned_words:   { emoji: '🚫', range: null },
  invite_links:   { emoji: '🔗', range: null },
  caps_spam:      { emoji: '🔠', range: [10, 100] },
  mention_spam:   { emoji: '📢', range: [2, 50] },
  repeated_spam:  { emoji: '🔁', range: [2, 20] },
  regex_match:    { emoji: '🧩', range: null },
  scam_links:     { emoji: '🎣', range: null },
  emoji_spam:     { emoji: '😀', range: [3, 50] },
  zalgo_text:     { emoji: '👾', range: [3, 20] },
  newline_spam:   { emoji: '↩️', range: [5, 100] },
  message_flood: { emoji: '⚡', range: [3, 30] },
  link_allowlist: { emoji: '✅', range: null },
};
const RULE_TYPE_KEYS = Object.keys(RULE_TYPES);
const DOMAIN_RE = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?\.[a-z0-9-]{2,}$/;
module.exports = { RULE_TYPES, RULE_TYPE_KEYS, DOMAIN_RE };
