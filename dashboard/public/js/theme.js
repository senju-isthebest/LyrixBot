(function () {
  const root = document.documentElement;
  const STORAGE_KEY = 'lyrix-theme';
  const DARK_DEFAULT = 'cyberpunk'; // الثيم المظلم الافتراضي لما "النظام" يفضّل الوضع الداكن
  const LIGHT_THEME = 'light';
  const NAMED_THEMES = ['cyberpunk', 'void', 'slate', 'light', 'ocean', 'sunset', 'forest', 'rose', 'royal', 'matrix', 'dawn', 'contrast', 'custom'];
  const LIGHT_FAMILY = ['light', 'dawn'];

  const prefersLight = window.matchMedia('(prefers-color-scheme: light)');

  function resolveSystemTheme() {
    return prefersLight.matches ? LIGHT_THEME : DARK_DEFAULT;
  }

  function applyTheme(pref) {
    const resolved = pref === 'system' ? resolveSystemTheme() : pref;
    root.setAttribute('data-theme', resolved);
    applyAppearance(resolved);
  }

  function applyAppearance(resolvedTheme) {
    try {
      const core = window.LyrixAppearanceCore;
      if (!core) return;
      const prefs = core.sanitize(localStorage.getItem('lyrix-appearance'));
      let hasSaved = false;
      try { hasSaved = !!JSON.parse(localStorage.getItem('lyrix-appearance') || 'null')?.anim; } catch (e) { /* تالف */ }
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      root.setAttribute('data-bg', prefs.bg);
      root.setAttribute('data-anim', reduced ? 'off' : (hasSaved ? prefs.anim : core.DEFAULTS.anim));
      root.setAttribute('data-click-fx', prefs.clickFx);
      root.setAttribute('data-font', prefs.font);
      root.setAttribute('data-fscale', String(prefs.fontScale));
      root.setAttribute('data-emoji', prefs.emojiSet);
      root.setAttribute('data-density', prefs.density);
      const customProps = ['--bg-0', '--bg-1', '--glass-bg', '--glass-border', '--accent-1', '--accent-2', '--accent-3', '--btn-end', '--success', '--warning', '--danger', '--text-1', '--text-2', '--glow', '--hairline', '--hover-tint', '--on-accent-text', '--notice-info-text', '--notice-warn-text', '--notice-crit-text'];
      customProps.forEach((p) => root.style.removeProperty(p));
      let isLight = LIGHT_FAMILY.indexOf(resolvedTheme) !== -1;
      if (resolvedTheme === 'custom') {
        const d = core.deriveCustomTokens(prefs.custom);
        Object.keys(d.tokens).forEach((k) => root.style.setProperty(k, d.tokens[k]));
        isLight = d.light;
        root.setAttribute('data-theme-light', d.light ? '1' : '0');
      } else root.removeAttribute('data-theme-light');
      const season = (!isLight && resolvedTheme !== 'contrast' && resolvedTheme !== 'custom' && prefs.accentHue === null) ? core.seasonFor(new Date(), prefs.seasonal) : null;
      if (season) root.setAttribute('data-season', season); else root.removeAttribute('data-season');
      const props = ['--accent-1', '--accent-2', '--accent-3', '--on-accent-text', '--glow', '--btn-end'];
      if (prefs.accentHue === null || resolvedTheme === 'contrast' || resolvedTheme === 'custom') { if (resolvedTheme !== 'custom') props.forEach((p) => root.style.removeProperty(p)); return; }
      const a = core.accentFromHue(prefs.accentHue, isLight);
      root.style.setProperty('--accent-1', a.accent1); root.style.setProperty('--accent-2', a.accent2);
      root.style.setProperty('--btn-end', a.accent2); root.style.setProperty('--accent-3', a.accent3); root.style.setProperty('--on-accent-text', a.onAccent);
      root.style.setProperty('--glow', a.glow);
    } catch (e) { /* التخزين/الميديا غير متاحين: نتجاهل بأمان */ }
  }

  function getSavedPreference() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'system' || NAMED_THEMES.includes(saved)) return saved;
    return 'system';
  }

  let currentPreference = getSavedPreference();
  applyTheme(currentPreference);

  prefersLight.addEventListener('change', () => {
    if (currentPreference === 'system') applyTheme('system');
  });

  window.LyrixTheme = {
    list: NAMED_THEMES.slice(),
    getPreference: () => currentPreference,
    setPreference(pref) {
      if (pref !== 'system' && NAMED_THEMES.indexOf(pref) === -1) return false;
      currentPreference = pref;
      try { localStorage.setItem(STORAGE_KEY, pref); } catch (e) { /* خاص/ممتلئ */ }
      applyTheme(pref);
      try { window.dispatchEvent(new Event('lyrix:appearance-changed')); } catch (_) { /* بيئة بلا Event */ }
      const sel = document.getElementById('theme-select');
      if (sel) sel.value = pref;
      return true;
    },
    reapply: () => applyTheme(currentPreference),
  };

  document.addEventListener('DOMContentLoaded', () => {
    const select = document.getElementById('theme-select');
    if (!select) return;
    select.value = currentPreference;
    select.addEventListener('change', () => {
      currentPreference = select.value;
      localStorage.setItem(STORAGE_KEY, currentPreference);
      applyTheme(currentPreference);
      try { window.dispatchEvent(new Event('lyrix:appearance-changed')); } catch (_) { /* بيئة بلا Event */ }
    });
  });
})();
