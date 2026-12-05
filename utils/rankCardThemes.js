'use strict';
const RANK_CARD_THEMES = Object.freeze({
  cyberpunk: Object.freeze({ bg0: '#05060f', bg1: '#0b0e1e', accent1: '#7f5af0', accent2: '#2cb1ff', text1: '#f4f4fb', text2: '#a3a8c3', success: '#2ee6a8', glass: '255,255,255', light: false }),
  void:      Object.freeze({ bg0: '#000000', bg1: '#08080a', accent1: '#5865f2', accent2: '#4752c4', text1: '#e8e9ee', text2: '#8b8f9c', success: '#23a55a', glass: '255,255,255', light: false }),
  slate:     Object.freeze({ bg0: '#12141c', bg1: '#191c26', accent1: '#64748b', accent2: '#94a3b8', text1: '#e2e8f0', text2: '#7c8496', success: '#4ade80', glass: '255,255,255', light: false }),
  light:     Object.freeze({ bg0: '#f3f4fa', bg1: '#ffffff', accent1: '#6c3ce9', accent2: '#0b7abc', text1: '#1a1b26', text2: '#585c70', success: '#11845a', glass: '0,0,0', light: true }),
});
const DEFAULT_THEME = 'cyberpunk';

function resolveRankCardTheme(name) {
  return Object.prototype.hasOwnProperty.call(RANK_CARD_THEMES, name) ? RANK_CARD_THEMES[name] : RANK_CARD_THEMES[DEFAULT_THEME];
}

function hexToRgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

module.exports = { RANK_CARD_THEMES, DEFAULT_THEME, resolveRankCardTheme, hexToRgba };
