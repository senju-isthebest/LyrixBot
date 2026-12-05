(function () {
  'use strict';
  var KEY = 'lyrix-scroll-keep';
  var MAX_AGE_MS = 20000;
  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  try { if ('scrollRestoration' in history) history.scrollRestoration = 'auto'; } catch (e) { /* ignore */ }

  function saveScroll() {
    try { sessionStorage.setItem(KEY, JSON.stringify({ p: location.pathname, y: Math.round(window.scrollY), t: Date.now() })); } catch (e) { /* ignore */ }
  }

  function restoreScroll() {
    var raw; try { raw = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); } catch (e) { return; }
    if (!raw || location.hash) return;
    var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if (nav && nav.type === 'back_forward') return;
    var s; try { s = JSON.parse(raw); } catch (e) { return; }
    if (!s || s.p !== location.pathname || Date.now() - s.t > MAX_AGE_MS || !(s.y > 0)) return;
    var tries = 0;
    (function apply() {
      window.scrollTo(0, s.y);
      if (++tries < 8 && Math.abs(window.scrollY - s.y) > 4) setTimeout(apply, 80 * tries);
    })();
  }
  document.addEventListener('DOMContentLoaded', restoreScroll);

  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (!(f instanceof HTMLFormElement) || e.defaultPrevented) return;
    var method = (f.getAttribute('method') || 'get').toLowerCase();
    var action = f.getAttribute('action') || '';
    var isSearch = method === 'get' && /\/search(\?|$)/.test(action);
    if (!isSearch && f.target !== '_blank') saveScroll();
    if (method === 'post' && !f.hasAttribute('data-no-lock')) {
      var btns = f.querySelectorAll('button[type="submit"], button:not([type]), input[type="submit"]');
      setTimeout(function () {
        btns.forEach(function (b) { b.disabled = true; b.classList.add('is-busy'); });
        setTimeout(function () { btns.forEach(function (b) { b.disabled = false; b.classList.remove('is-busy'); }); }, 8000); // تنزيلات/ردود بلا تنقّل
      }, 0);
    }
  }, true);
  window.addEventListener('pageshow', function (ev) { // رجوع من bfcache: لا نترك الأزرار مقفلة
    if (ev.persisted) document.querySelectorAll('.is-busy').forEach(function (b) { b.disabled = false; b.classList.remove('is-busy'); });
  });

  document.addEventListener('DOMContentLoaded', function () {
    var lang = document.getElementById('lang-select');
    if (lang) lang.addEventListener('change', function () {
      var u = new URL(location.href); u.searchParams.set('lang', lang.value);
      saveScroll(); location.assign(u.toString());
    });

    var prefs = document.getElementById('prefs-menu');
    if (prefs) {
      document.addEventListener('click', function (e) { if (prefs.open && !prefs.contains(e.target)) prefs.open = false; });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && prefs.open) { prefs.open = false; var s = prefs.querySelector('summary'); if (s) s.focus(); } });
      var ap = document.getElementById('appearance-open');
      if (ap) ap.addEventListener('click', function () { prefs.open = false; });
    }

    document.querySelectorAll('img.avatar').forEach(function (img) {
      var swap = function () {
        var span = document.createElement('span');
        span.className = 'avatar avatar-fallback'; span.setAttribute('aria-label', img.alt || '');
        span.textContent = String(img.alt || '?').trim().slice(0, 1).toUpperCase() || '?';
        img.replaceWith(span);
      };
      if (img.complete && img.naturalWidth === 0) swap(); else img.addEventListener('error', swap, { once: true });
    });

    var label = (document.documentElement.lang === 'ar') ? 'إلى الأعلى' : (document.documentElement.lang === 'fr') ? 'Haut de page' : 'Back to top';
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'to-top'; btn.hidden = true; btn.setAttribute('aria-label', label); btn.title = label; btn.textContent = '↑';
    btn.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' }); });
    document.body.appendChild(btn);
    var ticking = false;
    window.addEventListener('scroll', function () {
      if (ticking) return; ticking = true;
      requestAnimationFrame(function () { btn.hidden = window.scrollY < 700; ticking = false; });
    }, { passive: true });
  });
})();
