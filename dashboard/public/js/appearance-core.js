(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LyrixAppearanceCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const THEMES = ['cyberpunk', 'void', 'slate', 'light', 'ocean', 'sunset', 'forest', 'rose', 'royal', 'matrix', 'dawn', 'contrast', 'custom'];
  const LIGHT_THEMES = ['light', 'dawn'];
  const BACKGROUNDS = ['classic', 'aurora', 'particles', 'stars', 'waves', 'matrix', 'blobs', 'none'];
  const ANIM_LEVELS = ['full', 'subtle', 'off'];
  const CLICK_FX = ['ripple', 'burst', 'none'];
  const SOUND_PACKS = ['soft', 'glass', 'retro'];
  const SFX_EVENTS = ['click', 'hover', 'toggle', 'success', 'error', 'open', 'close'];
  const MUSIC_MOODS = ['calm', 'lofi', 'space', 'focus', 'custom'];
  const FONTS = ['system', 'inter', 'outfit', 'space-grotesk', 'nunito', 'lexend', 'atkinson', 'jetbrains-mono', 'cairo', 'kufi'];
  const FONT_SCALES = [90, 100, 110, 125];
  const EMOJI_SETS = ['lyrix', 'native'];
  const DENSITIES = ['comfortable', 'compact', 'spacious'];
  const SEASON_MODES = ['off', 'auto'];
  const SEASONS = ['ramadan', 'eid', 'halloween', 'newyear'];
  const CUSTOM_DEFAULT = Object.freeze({ bg: '#0b0e1e', text: '#f4f4fb', accent1: '#7f5af0', accent2: '#2cb1ff' });
  const EMOJI_MAP = {
    '\u26A0': 'warning', '\u2795': 'plus', '\u2796': 'minus', '\u2705': 'check', '\u274C': 'cross',
    '\u2B07': 'down', '\u2B06': 'up', '\u{1F5D1}': 'trash', '\u{1F512}': 'lock', '\u{1F513}': 'unlock',
    '\u{1F4CB}': 'clipboard', '\u{1F3AB}': 'ticket', '\u{1F39F}': 'ticket', '\u23F3': 'clock', '\u23F1': 'clock',
    '\u{1F3A8}': 'palette', '\u{1F6E1}': 'shield', '\u{1F4EE}': 'mailbox', '\u{1F4ED}': 'mailbox', '\u2699': 'gear',
    '\u{1F4E2}': 'megaphone', '\u{1F4E3}': 'megaphone', '\u{1F534}': 'reddot', '\u{1F7E2}': 'greendot', '\u{1F7E1}': 'yellowdot',
    '\u{1F535}': 'bluedot', '\u{1F4C5}': 'calendar', '\u{1F6A8}': 'siren', '\u{1F916}': 'robot', '\u{1F44B}': 'wave',
    '\u{1F3C6}': 'trophy', '\u{1F9E9}': 'puzzle', '\u2728': 'sparkle', '\u{1F4DD}': 'memo', '\u{1F50D}': 'search',
    '\u{1F50E}': 'search', '\u{1F4AC}': 'chat', '\u{1F389}': 'party', '\u{1F680}': 'rocket', '\u{1F4CA}': 'chart',
    '\u2B50': 'star', '\u{1F3D7}': 'construction', '\u{1F514}': 'bell', '\u{1F3A7}': 'headphones', '\u{1F511}': 'key',
    '\u{1F310}': 'globe', '\u{1F501}': 'repeat', '\u{1F3AE}': 'gamepad', '\u{1F517}': 'link', '\u{1F4F0}': 'news',
    '\u{1F4E1}': 'antenna', '\u{1F465}': 'people', '\u{1F464}': 'user', '\u{1F914}': 'think', '\u26D4': 'nodent',
    '\u{1F6AB}': 'nope', '\u{1F4DC}': 'scroll', '\u{1F4A1}': 'bulb', '\u{1F4E5}': 'tray-down', '\u{1F4E4}': 'tray-up',
    '\u{1F4E6}': 'box', '\u{1F441}': 'eye', '\u{1F440}': 'eye', '\u{1F92B}': 'shh', '\u{1F3C1}': 'flag', '\u{1F6A9}': 'flag',
    '\u{1F9ED}': 'compass', '\u{1F3F7}': 'tag', '\u{1F600}': 'grin', '\u{1F422}': 'turtle', '\u{1F6E0}': 'tools',
    '\u{1F4F6}': 'signal', '\u{1F4E8}': 'inbox', '\u270F': 'pencil', '\u270D': 'pencil', '\u{1F3C5}': 'medal',
    '\u{1F396}': 'medal', '\u26A1': 'bolt', '\u{1F5C4}': 'cabinet', '\u{1F5C2}': 'cabinet', '\u{1F48E}': 'gem',
    '\u{1F381}': 'gift', '\u{1F4CC}': 'pin', '\u{1F6D2}': 'cart', '\u{1F4B3}': 'card', '\u{1FA7A}': 'stethoscope',
    '\u{1F493}': 'heartbeat', '\u{1F4BE}': 'floppy', '\u{1F319}': 'moon', '\u{1F6AA}': 'door', '\u{1F4C8}': 'trendup',
    '\u{1F3E0}': 'home', '\u{1F504}': 'refresh', '\u{1F3B5}': 'music', '\u2696': 'scales', '\u{1F382}': 'cake',
    '\u{1F399}': 'mic', '\u{1F507}': 'mute', '\u{1F50A}': 'speaker', '\u{1F9FE}': 'receipt', '\u2709': 'envelope',
    '\u{1F947}': 'gold', '\u{1F948}': 'silver', '\u{1F949}': 'bronze', '\u{1F331}': 'sprout', '\u{1F4B0}': 'coins',
    '\u{1F44D}': 'thumbup', '\u{1F44E}': 'thumbdown', '\u{1F5BC}': 'image', '\u{1F50C}': 'plug', '\u{1F3AC}': 'film',
    '\u{1F524}': 'letters', '\u{1F520}': 'letters', '\u{1F4DF}': 'pager',
    '\u2764': 'heart', '\u{1F4C1}': 'folder', '\u{1F451}': 'crown', '\u{1F525}': 'fire', '\u{1F552}': 'clock',
  };

  const DEFAULTS = Object.freeze({
    bg: 'classic', anim: 'full', clickFx: 'ripple', accentHue: null,
    font: 'system', fontScale: 100, emojiSet: 'lyrix', density: 'comfortable', seasonal: 'off', custom: CUSTOM_DEFAULT,
    sounds: Object.freeze({ on: false, pack: 'soft', volume: 40, hover: false }),
    music: Object.freeze({ on: false, mood: 'calm', volume: 25 }),
  });

  const pick = (v, list, fallback) => (typeof v === 'string' && list.includes(v) ? v : fallback);
  const clampInt = (v, lo, hi, fallback) => {
    const n = typeof v === 'number' ? v : (typeof v === 'string' && /^-?\d{1,4}$/.test(v) ? Number(v) : NaN);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
  };

  function sanitize(raw) {
    let src = raw;
    if (typeof src === 'string') { try { src = JSON.parse(src); } catch (e) { src = null; } }
    if (!src || typeof src !== 'object' || Array.isArray(src)) src = {};
    const own = (o, k) => (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
    const s = own(src, 'sounds'), m = own(src, 'music');
    const hue = own(src, 'accentHue');
    return {
      bg: pick(own(src, 'bg'), BACKGROUNDS, DEFAULTS.bg),
      anim: pick(own(src, 'anim'), ANIM_LEVELS, DEFAULTS.anim),
      clickFx: pick(own(src, 'clickFx'), CLICK_FX, DEFAULTS.clickFx),
      accentHue: hue === null || hue === undefined ? null : clampInt(hue, 0, 359, null),
      font: pick(own(src, 'font'), FONTS, DEFAULTS.font),
      fontScale: (() => { const n = clampInt(own(src, 'fontScale'), 50, 200, DEFAULTS.fontScale); return FONT_SCALES.includes(n) ? n : DEFAULTS.fontScale; })(),
      emojiSet: pick(own(src, 'emojiSet'), EMOJI_SETS, DEFAULTS.emojiSet),
      density: pick(own(src, 'density'), DENSITIES, DEFAULTS.density),
      seasonal: pick(own(src, 'seasonal'), SEASON_MODES, DEFAULTS.seasonal),
      custom: sanitizeCustom(own(src, 'custom')),
      sounds: {
        on: own(s, 'on') === true,
        pack: pick(own(s, 'pack'), SOUND_PACKS, DEFAULTS.sounds.pack),
        volume: clampInt(own(s, 'volume'), 0, 100, DEFAULTS.sounds.volume),
        hover: own(s, 'hover') === true,
      },
      music: {
        on: own(m, 'on') === true,
        mood: pick(own(m, 'mood'), MUSIC_MOODS, DEFAULTS.music.mood),
        volume: clampInt(own(m, 'volume'), 0, 100, DEFAULTS.music.volume),
      },
    };
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
  }
  function luminance([r, g, b]) {
    const c = [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  const contrast = (l1, l2) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  const hex = ([r, g, b]) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');

  function accentFromHue(hue, light) {
    const h = clampInt(hue, 0, 359, 265);
    const l1 = light ? 42 : 62, l2 = light ? 38 : 58, l3 = light ? 40 : 60;
    let a1 = hslToRgb(h, 80, l1), a2 = hslToRgb(h + 40, 85, l2);
    const a3 = hslToRgb(h + 300, 85, l3);
    const onAccent = contrast(luminance(a1), 1) >= contrast(luminance(a1), 0) ? '#ffffff' : '#10121c';
    const textLum = onAccent === '#ffffff' ? 1 : luminance([16, 18, 28]);
    const fit = (hh, sat, l) => {
      const dir = onAccent === '#ffffff' ? -1 : 1;
      let rgb = hslToRgb(hh, sat, l);
      for (let i = 0; i < 40 && contrast(luminance(rgb), textLum) < 4.6; i++) { l += dir; rgb = hslToRgb(hh, sat, l); }
      return rgb;
    };
    a1 = fit(h, 80, l1); a2 = fit(h + 40, 85, l2);
    return { accent1: hex(a1), accent2: hex(a2), accent3: hex(a3), onAccent, glow: `0 0 22px rgba(${a1[0]}, ${a1[1]}, ${a1[2]}, ${light ? 0.22 : 0.42})` };
  }


  const HEX6 = /^#[0-9a-fA-F]{6}$/;
  function sanitizeCustom(raw) {
    const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const c = (k) => { const v = Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined; return typeof v === 'string' && HEX6.test(v) ? v.toLowerCase() : CUSTOM_DEFAULT[k]; };
    return { bg: c('bg'), text: c('text'), accent1: c('accent1'), accent2: c('accent2') };
  }
  const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  function rgbToHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l * 100];
    const d = max - min, sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, sat * 100, l * 100];
  }
  const mixRgb = (a, b, t) => a.map((v, i) => Math.round(v * (1 - t) + b[i] * t));
  const DARK_TEXT = [16, 18, 28];

  function fitAccent(rgb, textRgb, bgLum) {
    const [h, sat, l0] = rgbToHsl(rgb);
    const textLum = luminance(textRgb);
    let best = null;
    for (let d = 0; d <= 90; d++) {
      for (const l of [l0 - d, l0 + d]) {
        if (l < 6 || l > 94) continue;
        const cand = hslToRgb(h, Math.max(sat, 35), l);
        const cl = luminance(cand);
        if (contrast(cl, textLum) >= 4.6 && contrast(cl, bgLum) >= 3) { best = cand; break; }
      }
      if (best) break;
    }
    return best;
  }

  function deriveCustomTokens(colors) {
    const c = sanitizeCustom(colors);
    let bg0 = hexToRgb(c.bg);
    {
      const [bh, bs, bl0] = rgbToHsl(bg0);
      const ok = (rgbv) => {
        const lt = luminance(rgbv) > 0.35;
        const L0 = luminance(rgbv), L1 = luminance(mixRgb(rgbv, [255, 255, 255], lt ? 0.7 : 0.05));
        const txt = lt ? luminance(DARK_TEXT) : luminance([244, 244, 251]);   // نفس النص الاحتياطي المستعمل أدناه
        return Math.min(contrast(L0, txt), contrast(L1, txt)) >= 7.6;
      };
      for (let l = bl0, i = 0; !ok(bg0) && i < 60; i++) { l += bl0 < 50 ? -1 : 1; bg0 = hslToRgb(bh, bs, l); }
    }
    const bgLum = luminance(bg0);
    const light = bgLum > 0.35;
    const bg1 = mixRgb(bg0, light ? [255, 255, 255] : [255, 255, 255], light ? 0.7 : 0.05);
    const bg1Lum = luminance(bg1);
    let text1 = hexToRgb(c.text);
    const worstBg = () => Math.min(contrast(luminance(text1), bgLum), contrast(luminance(text1), bg1Lum));
    if (worstBg() < 7) text1 = light ? [16, 18, 28] : [244, 244, 251];
    let text2 = text1;
    for (let t = 0.45; t >= 0; t -= 0.05) {
      const cand = mixRgb(text1, bg0, t);
      if (Math.min(contrast(luminance(cand), bgLum), contrast(luminance(cand), bg1Lum)) >= 4.5) { text2 = cand; break; }
    }
    const pickFit = (hexColor) => {
      const rgb = hexToRgb(hexColor);
      let best = null;
      for (const txt of [[255, 255, 255], DARK_TEXT]) {
        const f = fitAccent(rgb, txt, bgLum);
        if (!f) continue;
        const dist = Math.abs(rgbToHsl(f)[2] - rgbToHsl(rgb)[2]);
        if (!best || dist < best.dist) best = { rgb: f, text: txt, dist };
      }
      return best || { rgb, text: contrast(luminance(rgb), 1) >= contrast(luminance(rgb), 0) ? [255, 255, 255] : DARK_TEXT };
    };
    const a1 = pickFit(c.accent1);
    // الطرف الثاني يجب أن يستعمل نفس لون نص الزر
    let a2rgb = hexToRgb(c.accent2);
    const f2 = fitAccent(a2rgb, a1.text, bgLum);
    a2rgb = f2 || fitAccentTextOnly(a2rgb, a1.text);
    const [h1] = rgbToHsl(a1.rgb);
    const a3 = (() => { const f = fitAccent(hslToRgb(h1 + 300, 80, light ? 40 : 60), a1.text, bgLum); return f || a1.rgb; })();
    const hx = (rgb) => hex(rgb);
    const rgba = (rgb, a) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;
    const tk = {
      '--bg-0': hx(bg0), '--bg-1': hx(bg1),
      '--glass-bg': rgba(text1, light ? 0.035 : 0.05), '--glass-border': rgba(text1, light ? 0.11 : 0.12),
      '--accent-1': hx(a1.rgb), '--accent-2': hx(a2rgb), '--accent-3': hx(a3), '--btn-end': hx(a2rgb),
      '--success': light ? '#11845a' : '#2ee6a8', '--warning': light ? '#a16606' : '#ffd166', '--danger': light ? '#d6304f' : '#ff5470',
      '--text-1': hx(text1), '--text-2': hx(text2),
      '--glow': `0 0 ${light ? 18 : 24}px ${rgba(a1.rgb, light ? 0.22 : 0.42)}`,
      '--hairline': rgba(text1, 0.08), '--hover-tint': rgba(text1, light ? 0.035 : 0.03),
      '--on-accent-text': hx(a1.text),
      '--notice-info-text': light ? '#1d4ed8' : '#b9cdfa', '--notice-warn-text': light ? '#92610a' : '#f5d38f', '--notice-crit-text': light ? '#b91c2c' : '#f5a5a7',
    };
    return { tokens: tk, light };
  }
  function fitAccentTextOnly(rgb, textRgb) {
    const [h, sat, l0] = rgbToHsl(rgb), tl = luminance(textRgb);
    for (let d = 0; d <= 90; d++) for (const l of [l0 - d, l0 + d]) {
      if (l < 4 || l > 96) continue;
      const cand = hslToRgb(h, Math.max(sat, 35), l);
      if (contrast(luminance(cand), tl) >= 4.6) return cand;
    }
    return rgb;
  }

  function seasonFor(date, mode, hijri) {
    if (mode !== 'auto' || !(date instanceof Date) || isNaN(date)) return null;
    const m = date.getMonth() + 1, d = date.getDate();
    if ((m === 12 && d >= 29) || (m === 1 && d <= 2)) return 'newyear';
    if (m === 10 && d >= 28) return 'halloween';
    let h = null;
    try { h = hijri ? hijri(date) : defaultHijri(date); } catch (e) { h = null; }
    if (h) {
      if (h.month === 9) return 'ramadan';
      if ((h.month === 10 && h.day <= 3) || (h.month === 12 && h.day >= 10 && h.day <= 13)) return 'eid';
    }
    return null;
  }
  function defaultHijri(date) {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { month: 'numeric', day: 'numeric' }).formatToParts(date);
    const g = (t) => Number((parts.find((p) => p.type === t) || {}).value);
    const month = g('month'), day = g('day');
    return Number.isFinite(month) && Number.isFinite(day) ? { month, day } : null;
  }

  const SFX = {
    soft: {
      click: [{ f: 520, at: 0, d: 0.07, type: 'sine', g: 0.5, to: 420 }],
      hover: [{ f: 880, at: 0, d: 0.03, type: 'sine', g: 0.18 }],
      toggle: [{ f: 440, at: 0, d: 0.06, type: 'sine', g: 0.45 }, { f: 660, at: 0.06, d: 0.08, type: 'sine', g: 0.45 }],
      success: [{ f: 523, at: 0, d: 0.12, type: 'sine', g: 0.5 }, { f: 659, at: 0.1, d: 0.12, type: 'sine', g: 0.5 }, { f: 784, at: 0.2, d: 0.22, type: 'sine', g: 0.5 }],
      error: [{ f: 220, at: 0, d: 0.16, type: 'triangle', g: 0.55 }, { f: 165, at: 0.14, d: 0.24, type: 'triangle', g: 0.55 }],
      open: [{ f: 400, at: 0, d: 0.12, type: 'sine', g: 0.4, to: 700 }],
      close: [{ f: 700, at: 0, d: 0.12, type: 'sine', g: 0.4, to: 400 }],
    },
    glass: {
      click: [{ f: 1568, at: 0, d: 0.12, type: 'triangle', g: 0.35 }, { f: 2349, at: 0, d: 0.09, type: 'sine', g: 0.18 }],
      hover: [{ f: 2637, at: 0, d: 0.04, type: 'sine', g: 0.12 }],
      toggle: [{ f: 1319, at: 0, d: 0.08, type: 'triangle', g: 0.35 }, { f: 1760, at: 0.07, d: 0.12, type: 'triangle', g: 0.35 }],
      success: [{ f: 1047, at: 0, d: 0.18, type: 'triangle', g: 0.35 }, { f: 1319, at: 0.09, d: 0.18, type: 'triangle', g: 0.35 }, { f: 1568, at: 0.18, d: 0.3, type: 'triangle', g: 0.35 }],
      error: [{ f: 392, at: 0, d: 0.2, type: 'triangle', g: 0.4 }, { f: 311, at: 0.12, d: 0.3, type: 'triangle', g: 0.4 }],
      open: [{ f: 988, at: 0, d: 0.18, type: 'triangle', g: 0.3, to: 1760 }],
      close: [{ f: 1760, at: 0, d: 0.18, type: 'triangle', g: 0.3, to: 988 }],
    },
    retro: {
      click: [{ f: 760, at: 0, d: 0.05, type: 'square', g: 0.16 }],
      hover: [{ f: 1200, at: 0, d: 0.02, type: 'square', g: 0.07 }],
      toggle: [{ f: 520, at: 0, d: 0.05, type: 'square', g: 0.16 }, { f: 780, at: 0.05, d: 0.06, type: 'square', g: 0.16 }],
      success: [{ f: 523, at: 0, d: 0.07, type: 'square', g: 0.16 }, { f: 659, at: 0.07, d: 0.07, type: 'square', g: 0.16 }, { f: 784, at: 0.14, d: 0.07, type: 'square', g: 0.16 }, { f: 1047, at: 0.21, d: 0.16, type: 'square', g: 0.16 }],
      error: [{ f: 196, at: 0, d: 0.12, type: 'sawtooth', g: 0.18 }, { f: 147, at: 0.12, d: 0.2, type: 'sawtooth', g: 0.18 }],
      open: [{ f: 300, at: 0, d: 0.1, type: 'square', g: 0.14, to: 900 }],
      close: [{ f: 900, at: 0, d: 0.1, type: 'square', g: 0.14, to: 300 }],
    },
  };

  const NOTE = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const PROGRESSIONS = {
    calm: [[48, 55, 59, 64], [45, 52, 60, 64], [41, 48, 57, 64], [43, 50, 59, 62]],      // Cmaj7 Am7 Fmaj7 G6
    lofi: [[50, 57, 60, 65, 69], [43, 53, 59, 64, 69], [48, 55, 59, 62, 67], [45, 55, 60, 64, 67]], // Dm9 G13 Cmaj9 Am9
    space: [[38, 45, 50], [38, 45, 52], [36, 43, 50], [38, 45, 49]],
    focus: [[36, 43], [36, 41], [38, 43], [34, 41]],
  };
  const PENTA = [0, 2, 4, 7, 9];
  function planBar(mood, barIndex, seed) {
    const m = ['calm', 'lofi', 'space', 'focus'].includes(mood) ? mood : 'calm';
    const rnd = mulberry32(((seed | 0) + 1) * 7919 + (barIndex | 0) * 104729);
    const prog = PROGRESSIONS[m][((barIndex % 4) + 4) % 4];
    const ev = [];
    if (m === 'calm') {
      const bar = 8;
      ev.push({ type: 'pad', at: 0, dur: bar + 1.5, freqs: prog.map(NOTE), gain: 0.5, wave: 'sine' });
      const n = 2 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) ev.push({ type: 'bell', at: 0.5 + rnd() * (bar - 1.5), dur: 2.2, freqs: [NOTE(72 + PENTA[Math.floor(rnd() * 5)] + (rnd() < 0.3 ? 12 : 0))], gain: 0.22, wave: 'sine' });
      return { barSeconds: bar, noiseBed: false, events: ev };
    }
    if (m === 'lofi') {
      const beat = 60 / 72, bar = beat * 4;
      [0, 2.5].forEach((b) => ev.push({ type: 'chord', at: b * beat, dur: beat * 1.6, freqs: prog.map(NOTE), gain: 0.28, wave: 'triangle' }));
      ev.push({ type: 'bass', at: 0, dur: beat * 1.4, freqs: [NOTE(prog[0] - 12)], gain: 0.5, wave: 'sine' });
      ev.push({ type: 'bass', at: 2.5 * beat, dur: beat * 1.2, freqs: [NOTE(prog[0] - 12 + (rnd() < 0.5 ? 7 : 0))], gain: 0.45, wave: 'sine' });
      ev.push({ type: 'kick', at: 0, dur: 0.18, gain: 0.8 }, { type: 'kick', at: 2.5 * beat, dur: 0.18, gain: 0.7 });
      ev.push({ type: 'snare', at: beat, dur: 0.14, gain: 0.35 }, { type: 'snare', at: 3 * beat, dur: 0.14, gain: 0.35 });
      for (let i = 0; i < 8; i++) if (rnd() < 0.85) ev.push({ type: 'hat', at: i * beat / 2 + (rnd() * 0.02), dur: 0.05, gain: 0.12 + rnd() * 0.06 });
      if (rnd() < 0.7) ev.push({ type: 'bell', at: beat * (0.5 + Math.floor(rnd() * 6) / 2), dur: 0.9, freqs: [NOTE(prog[prog.length - 1] + 12 + PENTA[Math.floor(rnd() * 5)] - 4)], gain: 0.16, wave: 'triangle' });
      return { barSeconds: bar, noiseBed: true, events: ev };
    }
    if (m === 'space') {
      const bar = 12;
      ev.push({ type: 'pad', at: 0, dur: bar + 3, freqs: prog.map(NOTE), gain: 0.45, wave: 'sawtooth' });
      const n = 1 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) ev.push({ type: 'bell', at: 1 + rnd() * (bar - 3), dur: 4, freqs: [NOTE(74 + [0, 2, 6, 7, 11][Math.floor(rnd() * 5)] + 12 * Math.floor(rnd() * 2))], gain: 0.14, wave: 'sine' });
      return { barSeconds: bar, noiseBed: false, events: ev };
    }
    const bar = 10; // focus: مطر هادئ + قاعدة منخفضة
    ev.push({ type: 'pad', at: 0, dur: bar + 2, freqs: prog.map(NOTE), gain: 0.4, wave: 'sine' });
    return { barSeconds: bar, noiseBed: true, events: ev };
  }

  return { THEMES, LIGHT_THEMES, BACKGROUNDS, ANIM_LEVELS, CLICK_FX, SOUND_PACKS, SFX_EVENTS, MUSIC_MOODS, FONTS, FONT_SCALES, EMOJI_SETS, EMOJI_MAP, DENSITIES, SEASON_MODES, SEASONS, CUSTOM_DEFAULT, sanitizeCustom, deriveCustomTokens, seasonFor, DEFAULTS, SFX, sanitize, accentFromHue, planBar, contrast, luminance };
});
