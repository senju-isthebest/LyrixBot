(function () {
  'use strict';
  const Core = window.LyrixAppearanceCore;
  if (!Core) return;
  const root = document.documentElement;
  const KEY = 'lyrix-appearance';
  const reducedMq = window.matchMedia('(prefers-reduced-motion: reduce)');

  let state = Core.sanitize(safeGet(KEY));
  function safeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) { /* وضع خاص/ممتلئ: التفضيل يعمل لهذه الجلسة فقط */ }
    schedulePush();
  }

  const SYNC_KEY = 'lyrix-appearance-sync', META_KEY = 'lyrix-appearance-meta';
  const loggedIn = !!document.querySelector('meta[name="lyrix-user"]');
  const csrf = () => (document.querySelector('meta[name="csrf-token"]') || {}).content || '';
  const syncOn = () => loggedIn && safeGet(SYNC_KEY) !== 'off';
  let pushTimer = 0, applyingRemote = false;
  function metaTs() { try { return Number(JSON.parse(safeGet(META_KEY) || '{}').updatedAt) || 0; } catch (e) { return 0; } }
  function setMetaTs(ts) { try { localStorage.setItem(META_KEY, JSON.stringify({ updatedAt: ts })); } catch (e) { /* ok */ } }
  function schedulePush() {
    if (!syncOn() || applyingRemote) return;
    setMetaTs(Date.now());
    clearTimeout(pushTimer); pushTimer = setTimeout(push, 800);
  }
  async function push() {
    if (!syncOn()) return;
    try {
      await fetch('/api/appearance', {
        method: 'PUT', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() },
        body: JSON.stringify({ prefs: state, theme: window.LyrixTheme ? window.LyrixTheme.getPreference() : 'system', updatedAt: metaTs() || Date.now() }),
      });
    } catch (e) { /* offline: يُعاد عند التغيير التالي */ }
  }
  async function pull() {
    if (!syncOn()) return;
    try {
      const r = await fetch('/api/appearance', { credentials: 'same-origin', cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      const local = metaTs();
      if (!j.prefs) { if (safeGet(KEY)) { if (!local) setMetaTs(Date.now()); push(); } return; }
      if (j.updatedAt > local) {
        applyingRemote = true;
        const keepCustom = state.music.mood === 'custom';
        state = Core.sanitize(j.prefs);
        if (keepCustom) state.music.mood = 'custom';
        save(); setMetaTs(j.updatedAt);
        if (window.LyrixTheme && j.theme) window.LyrixTheme.setPreference(j.theme);
        commit(); setSfxVolume(); reflectMusic();
        applyingRemote = false;
      } else if (j.updatedAt < local) push();
    } catch (e) { applyingRemote = false; }
  }
  window.addEventListener('lyrix:appearance-changed', schedulePush);
  const motionAllowed = () => !reducedMq.matches && state.anim !== 'off';

  const canvas = document.getElementById('particle-canvas');
  const ctx = canvas ? canvas.getContext('2d') : null;
  let W = 0, H = 0, DPR = 1, rafId = 0, bgItems = [], lastFrame = 0, bgKind = null, tAcc = 0;
  const mouse = { x: 0.5, y: 0.5 };

  function cssVar(n, fb) { const v = getComputedStyle(root).getPropertyValue(n).trim(); return v || fb; }
  function hexToRgb(h) {
    const m = /^#?([0-9a-f]{6})$/i.exec(h);
    if (!m) return [127, 90, 240];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  let col1 = [127, 90, 240], col2 = [44, 177, 255];
  function readColors() { col1 = hexToRgb(cssVar('--accent-1', '#7f5af0')); col2 = hexToRgb(cssVar('--accent-2', '#2cb1ff')); }
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  function resize() {
    if (!canvas) return;
    DPR = Math.min(window.devicePixelRatio || 1, 1.5);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.floor(W * DPR); canvas.height = Math.floor(H * DPR);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    initBg();
  }

  function effectiveKind() {
    const k = state.bg;
    if (k === 'classic' || k === 'particles') return 'particles';
    if (k === 'stars' || k === 'waves' || k === 'matrix' || k === 'blobs') return k;
    return null; // aurora (CSS فقط) / none
  }

  function initBg() {
    bgKind = effectiveKind(); bgItems = [];
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    const area = W * H, speed = state.anim === 'subtle' ? 0.5 : 1;
    if (bgKind === 'particles') {
      const n = Math.min(70, Math.floor(area / 22000));
      for (let i = 0; i < n; i++) bgItems.push({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 0.25 * speed, vy: (Math.random() - 0.5) * 0.25 * speed, r: Math.random() * 1.6 + 0.4 });
    } else if (bgKind === 'stars') {
      const n = Math.min(160, Math.floor(area / 9000));
      for (let i = 0; i < n; i++) bgItems.push({ x: Math.random() * W, y: Math.random() * H, z: Math.random() * 0.9 + 0.1, ph: Math.random() * 6.28, sp: 0.5 + Math.random() * 1.5 });
    } else if (bgKind === 'blobs') {
      for (let i = 0; i < 5; i++) bgItems.push({ x: Math.random(), y: Math.random(), vx: (Math.random() - 0.5) * 0.00012 * speed, vy: (Math.random() - 0.5) * 0.00012 * speed, r: 0.25 + Math.random() * 0.25, c: i % 2 });
    } else if (bgKind === 'matrix') {
      const cols = Math.floor(W / 18);
      for (let i = 0; i < cols; i++) bgItems.push({ y: Math.random() * H, sp: 40 + Math.random() * 90, len: 8 + Math.floor(Math.random() * 14), chars: null });
    }
  }

  const GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺ01ﾅﾆﾇﾈﾉ23456789';
  function frame(ts) {
    rafId = 0;
    if (!ctx || !bgKind || !motionAllowed() || document.hidden) return;
    const minDt = state.anim === 'subtle' ? 1000 / 20 : 1000 / 60;
    const dt = ts - lastFrame;
    if (dt < minDt - 1) { rafId = requestAnimationFrame(frame); return; }
    lastFrame = ts; tAcc += Math.min(dt, 100) / 1000;
    ctx.clearRect(0, 0, W, H);
    if (bgKind === 'particles') drawParticles();
    else if (bgKind === 'stars') drawStars();
    else if (bgKind === 'waves') drawWaves();
    else if (bgKind === 'blobs') drawBlobs(dt);
    else if (bgKind === 'matrix') drawMatrix(Math.min(dt, 100) / 1000);
    rafId = requestAnimationFrame(frame);
  }
  function drawParticles() {
    ctx.fillStyle = rgba(col1, 0.55);
    for (const p of bgItems) {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0 || p.x > W) p.vx *= -1;
      if (p.y < 0 || p.y > H) p.vy *= -1;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
    }
    ctx.strokeStyle = rgba(col1, 0.09);
    for (let i = 0; i < bgItems.length; i++) for (let j = i + 1; j < bgItems.length; j++) {
      const a = bgItems[i], b = bgItems[j], dx = a.x - b.x, dy = a.y - b.y;
      if (dx * dx + dy * dy < 14400) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    }
  }
  function drawStars() {
    const ox = (mouse.x - 0.5) * 24, oy = (mouse.y - 0.5) * 24;
    for (const s of bgItems) {
      const tw = 0.55 + 0.45 * Math.sin(tAcc * s.sp + s.ph);
      ctx.fillStyle = rgba(s.z > 0.6 ? col2 : [235, 238, 255], 0.25 + 0.6 * tw * s.z);
      ctx.beginPath(); ctx.arc(((s.x + ox * s.z) % W + W) % W, ((s.y + oy * s.z) % H + H) % H, s.z * 1.5, 0, 6.2832); ctx.fill();
    }
  }
  function drawWaves() {
    const layers = 3;
    for (let l = 0; l < layers; l++) {
      ctx.beginPath(); ctx.moveTo(0, H);
      const base = H * (0.72 + l * 0.08), amp = 18 + l * 10, k = 0.004 - l * 0.0007, sp = 0.5 + l * 0.25;
      for (let x = 0; x <= W; x += 16) ctx.lineTo(x, base + Math.sin(x * k + tAcc * sp + l) * amp + Math.sin(x * k * 2.3 - tAcc * sp * 0.7) * amp * 0.4);
      ctx.lineTo(W, H); ctx.closePath();
      ctx.fillStyle = rgba(l % 2 ? col2 : col1, 0.09 + l * 0.02); ctx.fill();
    }
  }
  function drawBlobs(dt) {
    for (const b of bgItems) {
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < 0 || b.x > 1) b.vx *= -1;
      if (b.y < 0 || b.y > 1) b.vy *= -1;
      const r = b.r * Math.max(W, H), g = ctx.createRadialGradient(b.x * W, b.y * H, 0, b.x * W, b.y * H, r);
      g.addColorStop(0, rgba(b.c ? col2 : col1, 0.22)); g.addColorStop(1, rgba(b.c ? col2 : col1, 0));
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
  }
  function drawMatrix(dt) {
    ctx.font = '14px monospace';
    for (let i = 0; i < bgItems.length; i++) {
      const c = bgItems[i]; c.y += c.sp * dt;
      if (!c.chars || Math.random() < 0.05) c.chars = Array.from({ length: c.len }, () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)]);
      if (c.y - c.len * 16 > H) { c.y = 0; }
      for (let k = 0; k < c.len; k++) {
        ctx.fillStyle = rgba(k === 0 ? [220, 255, 235] : col1, k === 0 ? 0.75 : 0.5 * (1 - k / c.len));
        ctx.fillText(c.chars[k], i * 18, c.y - k * 16);
      }
    }
  }
  function startBg() {
    if (!canvas) return;
    canvas.style.display = bgKind && !reducedMq.matches ? '' : 'none';
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    if (ctx) ctx.clearRect(0, 0, W, H);
    if (bgKind && motionAllowed() && !document.hidden) rafId = requestAnimationFrame(frame);
  }
  function applyBackground() { readColors(); resize(); startBg(); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) startBg(); });
  window.addEventListener('resize', () => { clearTimeout(applyBackground._t); applyBackground._t = setTimeout(applyBackground, 150); });
  window.addEventListener('pointermove', (e) => { mouse.x = e.clientX / (W || 1); mouse.y = e.clientY / (H || 1); }, { passive: true });
  new MutationObserver(() => { readColors(); }).observe(root, { attributes: true, attributeFilter: ['data-theme', 'style'] });
  reducedMq.addEventListener && reducedMq.addEventListener('change', () => { root.dataset.anim = reducedMq.matches ? 'off' : state.anim; applyBackground(); syncPanel(); });

  const FX_TARGET = 'button, .btn, a.btn, [role="button"], summary, .sidebar a, .ap-chip, .ap-swatch';
  let activeFx = 0;
  function fxTarget(e) {
    const el = e.target && e.target.closest ? e.target.closest(FX_TARGET) : null;
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return null;
    return el;
  }
  document.addEventListener('pointerdown', (e) => {
    if (!e.isTrusted || e.button > 0 || !motionAllowed() || state.clickFx === 'none') return;
    const el = fxTarget(e);
    if (!el || activeFx > 12) return;
    activeFx++;
    const done = () => { activeFx = Math.max(0, activeFx - 1); };
    if (state.clickFx === 'burst' && state.anim === 'full') burst(e.clientX, e.clientY, done); else ripple(el, e.clientX, e.clientY, done);
  }, { passive: true });
  function ripple(el, x, y, done) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return done();
    const box = document.createElement('span');
    box.className = 'fx-ripple-box'; box.setAttribute('aria-hidden', 'true');
    Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: getComputedStyle(el).borderRadius });
    const dot = document.createElement('span'); dot.className = 'fx-ripple';
    const d = Math.max(r.width, r.height) * 2;
    Object.assign(dot.style, { width: d + 'px', height: d + 'px', left: (x - r.left - d / 2) + 'px', top: (y - r.top - d / 2) + 'px' });
    box.appendChild(dot); document.body.appendChild(box);
    setTimeout(() => { box.remove(); done(); }, 650);
  }
  function burst(x, y, done) {
    const box = document.createElement('span');
    box.className = 'fx-burst'; box.setAttribute('aria-hidden', 'true');
    box.style.left = x + 'px'; box.style.top = y + 'px';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * 6.2832 + Math.random() * 0.5, d = 26 + Math.random() * 26;
      const p = document.createElement('i');
      p.style.setProperty('--dx', Math.cos(a) * d + 'px'); p.style.setProperty('--dy', Math.sin(a) * d + 'px');
      p.style.background = i % 2 ? 'var(--accent-2)' : 'var(--accent-1)';
      box.appendChild(p);
    }
    document.body.appendChild(box);
    setTimeout(() => { box.remove(); done(); }, 700);
  }

  let ac = null, sfxGain = null, musicGain = null, noiseBuf = null;
  function ensureAudio() {
    if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return ac; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ac = new AC(); } catch (e) { return null; }
    const comp = ac.createDynamicsCompressor(); comp.connect(ac.destination);
    sfxGain = ac.createGain(); sfxGain.connect(comp);
    musicGain = ac.createGain(); musicGain.gain.value = 0; musicGain.connect(comp);
    setSfxVolume(); return ac;
  }
  const curve = (v) => Math.pow(v / 100, 2);
  function setSfxVolume() { if (sfxGain) sfxGain.gain.value = curve(state.sounds.volume); }
  function tone(dest, f, start, dur, type, gain, to, attack, release) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, start);
    if (to) o.frequency.exponentialRampToValueAtTime(to, start + dur);
    const a = attack == null ? 0.005 : attack, rel = release == null ? dur * 0.7 : release;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + a);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur + rel * 0.2);
    o.connect(g); g.connect(dest); o.start(start); o.stop(start + dur + 0.2 + (release || 0));
    return { o, g };
  }
  let lastSfx = 0;
  function sfx(name) {
    if (!state.sounds.on || state.sounds.volume === 0) return;
    const pack = Core.SFX[state.sounds.pack] || Core.SFX.soft, def = pack[name];
    if (!def) return;
    const now = performance.now();
    if (now - lastSfx < 35) return; // لا تراكب مفرط
    lastSfx = now;
    if (!ensureAudio()) return;
    const t0 = ac.currentTime + 0.005;
    def.forEach((n) => tone(sfxGain, n.f, t0 + n.at, n.d, n.type, n.g, n.to));
  }
  const CLICK_SEL = 'button, .btn, a.btn, [role="button"], summary, .sidebar a, a[href]';
  document.addEventListener('click', (e) => {
    if (!e.isTrusted || !state.sounds.on) return;
    const el = e.target && e.target.closest ? e.target.closest(CLICK_SEL) : null;
    if (!el || el.disabled) return;
    if (el.closest('#appearance-dialog')) { if (!el.closest('[data-ap-silent]')) sfx('click'); return; }
    sfx('click');
  }, true);
  document.addEventListener('change', (e) => {
    if (!e.isTrusted || !state.sounds.on) return;
    const t = e.target;
    if (t && (t.type === 'checkbox' || t.type === 'radio' || t.tagName === 'SELECT')) sfx('toggle');
  }, true);
  let lastHover = null, lastHoverAt = 0;
  document.addEventListener('pointerover', (e) => {
    if (!state.sounds.on || !state.sounds.hover || e.pointerType !== 'mouse') return;
    const el = e.target.closest ? e.target.closest('button, .btn, a.btn, .sidebar a') : null;
    if (!el || el === lastHover) return;
    lastHover = el;
    const now = performance.now(); if (now - lastHoverAt < 90) return; lastHoverAt = now;
    sfx('hover');
  }, { passive: true });
  const toastStack = document.getElementById('toast-stack');
  if (toastStack) new MutationObserver((muts) => {
    for (const m of muts) m.addedNodes.forEach((n) => {
      if (!(n instanceof HTMLElement)) return;
      if (n.classList.contains('success')) sfx('success');
      else if (n.classList.contains('error') || n.classList.contains('warning')) sfx('error');
    });
  }).observe(toastStack, { childList: true });

  let playing = false, schedTimer = 0, nextBarAt = 0, barIdx = 0, seed = (Date.now() & 0xffff), liveNodes = new Set(), bedNodes = null, customAudio = null, startToken = 0;
  function track(n) { liveNodes.add(n); n.onended = () => liveNodes.delete(n); }
  function noiseBuffer() {
    if (noiseBuf) return noiseBuf;
    const len = ac.sampleRate * 2, b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return (noiseBuf = b);
  }
  function noiseHit(t, dur, gain, type, freq) {
    const s = ac.createBufferSource(); s.buffer = noiseBuffer();
    const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ac.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(musicGain); s.start(t, Math.random()); s.stop(t + dur + 0.05); track(s);
  }
  function playEvent(e, t0) {
    const t = t0 + e.at;
    if (e.type === 'pad' || e.type === 'chord') {
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = e.type === 'pad' ? 900 : 1500; lp.Q.value = 0.4;
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t);
      const atk = e.type === 'pad' ? Math.min(2, e.dur * 0.35) : 0.03;
      g.gain.linearRampToValueAtTime(e.gain / Math.max(2, e.freqs.length * 1.6), t + atk);
      g.gain.setValueAtTime(e.gain / Math.max(2, e.freqs.length * 1.6), t + e.dur * 0.55);
      g.gain.exponentialRampToValueAtTime(0.0001, t + e.dur);
      lp.connect(g); g.connect(musicGain);
      e.freqs.forEach((f) => [-5, 5].forEach((cents) => { const o = ac.createOscillator(); o.type = e.wave; o.frequency.value = f; o.detune.value = cents; o.connect(lp); o.start(t); o.stop(t + e.dur + 0.1); track(o); }));
    } else if (e.type === 'bell') {
      const n = tone(musicGain, e.freqs[0], t, e.dur, e.wave, e.gain, null, 0.01, e.dur * 0.5); track(n.o);
      const n2 = tone(musicGain, e.freqs[0] * 2.005, t, e.dur * 0.6, 'sine', e.gain * 0.3, null, 0.01, e.dur * 0.3); track(n2.o);
    } else if (e.type === 'bass') {
      const n = tone(musicGain, e.freqs[0], t, e.dur, e.wave, e.gain, null, 0.02, e.dur * 0.3); track(n.o);
    } else if (e.type === 'kick') {
      const n = tone(musicGain, 120, t, e.dur, 'sine', e.gain, 42, 0.003, 0.05); track(n.o);
    } else if (e.type === 'snare') noiseHit(t, e.dur, e.gain, 'bandpass', 1800);
    else if (e.type === 'hat') noiseHit(t, e.dur, e.gain, 'highpass', 7000);
  }
  function startBed(mood) {
    stopBed();
    const s = ac.createBufferSource(); s.buffer = noiseBuffer(); s.loop = true;
    const f = ac.createBiquadFilter();
    if (mood === 'focus') { f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 0.25; } else { f.type = 'lowpass'; f.frequency.value = 2600; }
    const g = ac.createGain(); g.gain.value = mood === 'focus' ? 0.07 : 0.012; // لوفاي: خشخشة فينيل خفيفة
    s.connect(f); f.connect(g); g.connect(musicGain); s.start();
    bedNodes = { s, g };
  }
  function stopBed() { if (bedNodes) { try { bedNodes.s.stop(); } catch (e) { /* منتهٍ */ } bedNodes = null; } }
  function scheduler() {
    if (!playing) return;
    while (nextBarAt < ac.currentTime + 1.6) {
      const plan = Core.planBar(state.music.mood, barIdx, seed);
      plan.events.forEach((e) => playEvent(e, nextBarAt));
      nextBarAt += plan.barSeconds; barIdx++;
    }
  }
  async function musicStart() {
    const token = ++startToken;
    if (state.music.mood === 'custom') {
      const blob = await idbGet().catch(() => null);
      if (token !== startToken) return;
      if (!blob) { state.music.mood = 'calm'; save(); syncPanel(); } else {
        stopCustom();
        customAudio = new Audio(URL.createObjectURL(blob)); customAudio.loop = true; customAudio.volume = curve(state.music.volume);
        try { await customAudio.play(); playing = true; } catch (e) { stopCustom(); playing = false; }
        reflectMusic(); return;
      }
    }
    if (!ensureAudio()) return;
    if (token !== startToken) return;
    playing = true; barIdx = 0; seed = (Date.now() & 0xffff); nextBarAt = ac.currentTime + 0.15;
    const plan0 = Core.planBar(state.music.mood, 0, seed);
    if (plan0.noiseBed) startBed(state.music.mood);
    musicGain.gain.cancelScheduledValues(ac.currentTime);
    musicGain.gain.setValueAtTime(0.0001, ac.currentTime);
    musicGain.gain.linearRampToValueAtTime(curve(state.music.volume), ac.currentTime + 1.5);
    clearInterval(schedTimer); schedTimer = setInterval(scheduler, 250); scheduler();
    reflectMusic();
  }
  function stopCustom() { if (customAudio) { customAudio.pause(); try { URL.revokeObjectURL(customAudio.src); } catch (e) { /* ok */ } customAudio = null; } }
  function musicStop() {
    startToken++;
    const wasPlaying = playing; playing = false;
    clearInterval(schedTimer); schedTimer = 0;
    stopCustom();
    if (ac && wasPlaying) {
      const t = ac.currentTime;
      musicGain.gain.cancelScheduledValues(t); musicGain.gain.setValueAtTime(musicGain.gain.value, t); musicGain.gain.linearRampToValueAtTime(0.0001, t + 0.8);
      setTimeout(() => { if (!playing) { liveNodes.forEach((n) => { try { n.stop(); } catch (e) { /* منتهٍ */ } }); liveNodes.clear(); stopBed(); } }, 900);
    }
    reflectMusic();
  }
  function setMusicVolume() {
    if (customAudio) customAudio.volume = curve(state.music.volume);
    if (ac && playing && musicGain) { musicGain.gain.cancelScheduledValues(ac.currentTime); musicGain.gain.setTargetAtTime(curve(state.music.volume), ac.currentTime, 0.05); }
  }
  let armed = false;
  function armAutostart() {
    if (armed || !state.music.on || playing) return;
    armed = true;
    const go = () => { document.removeEventListener('pointerdown', go, true); document.removeEventListener('keydown', go, true); armed = false; if (state.music.on && !playing) musicStart(); };
    document.addEventListener('pointerdown', go, true); document.addEventListener('keydown', go, true);
  }
  const toggleBtn = document.getElementById('audio-toggle');
  function reflectMusic() {
    if (toggleBtn) {
      toggleBtn.textContent = state.music.on ? '🎵' : '🔇';
      toggleBtn.setAttribute('aria-pressed', state.music.on ? 'true' : 'false');
      toggleBtn.classList.toggle('is-on', state.music.on);
    }
    syncPanel();
  }
  function setMusicOn(on) {
    state.music.on = !!on; save();
    if (state.music.on) musicStart(); else musicStop();
    reflectMusic();
  }
  if (toggleBtn) toggleBtn.addEventListener('click', () => setMusicOn(!state.music.on));

  // IndexedDB: ملف موسيقى مخصّص على جهاز المستخدم فقط
  const MAX_FILE = 30 * 1024 * 1024;
  function idb() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('no idb'));
      const r = indexedDB.open('lyrix-appearance', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function idbGet() { const db = await idb(); return new Promise((res, rej) => { const q = db.transaction('files').objectStore('files').get('music'); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); }); }
  async function idbPut(blob) { const db = await idb(); return new Promise((res, rej) => { const q = db.transaction('files', 'readwrite').objectStore('files').put(blob, 'music'); q.onsuccess = () => res(); q.onerror = () => rej(q.error); }); }
  async function idbDel() { const db = await idb(); return new Promise((res, rej) => { const q = db.transaction('files', 'readwrite').objectStore('files').delete('music'); q.onsuccess = () => res(); q.onerror = () => rej(q.error); }); }

  const dlg = document.getElementById('appearance-dialog');
  const $ = (sel) => (dlg ? dlg.querySelector(sel) : null);
  function setRadio(name, value) { if (!dlg) return; dlg.querySelectorAll(`input[name="${name}"]`).forEach((r) => { r.checked = r.value === String(value); }); }
  function syncPanel() {
    if (!dlg) return;
    setRadio('ap-theme', window.LyrixTheme ? window.LyrixTheme.getPreference() : 'system');
    setRadio('ap-bg', state.bg); setRadio('ap-anim', state.anim); setRadio('ap-clickfx', state.clickFx);
    setRadio('ap-fscale', state.fontScale); setRadio('ap-emoji', state.emojiSet);
    setRadio('ap-density', state.density);
    const seas = $('#ap-seasonal'); if (seas) seas.checked = state.seasonal === 'auto';
    ['bg', 'text', 'accent1', 'accent2'].forEach((k) => { const i = dlg.querySelector('[data-custom="' + k + '"]'); if (i) i.value = state.custom[k]; });
    const cs = dlg.querySelector('.ap-swatch[data-theme="custom"]');
    if (cs) { const d = Core.deriveCustomTokens(state.custom).tokens; Object.keys(d).forEach((k) => cs.style.setProperty(k, d[k])); }
    const syncCb = $('#ap-sync'); if (syncCb) { syncCb.checked = syncOn(); syncCb.disabled = !loggedIn; }
    const fontSel = $('#ap-font'); if (fontSel) fontSel.value = state.font;
    const reduced = reducedMq.matches;
    dlg.querySelectorAll('input[name="ap-anim"]').forEach((r) => { r.disabled = reduced; });
    const note = $('#ap-reduced-note'); if (note) note.hidden = !reduced;
    const hue = $('#ap-hue'); if (hue) hue.value = state.accentHue === null ? 265 : state.accentHue;
    const hueOff = $('#ap-hue-default'); if (hueOff) hueOff.checked = state.accentHue === null;
    if (hue) hue.disabled = state.accentHue === null;
    const set = (id, fn) => { const el = $(id); if (el) fn(el); };
    set('#ap-sounds-on', (el) => { el.checked = state.sounds.on; });
    set('#ap-sound-pack', (el) => { el.value = state.sounds.pack; el.disabled = !state.sounds.on; });
    set('#ap-sound-vol', (el) => { el.value = state.sounds.volume; el.disabled = !state.sounds.on; });
    set('#ap-sound-hover', (el) => { el.checked = state.sounds.hover; el.disabled = !state.sounds.on; });
    set('#ap-sound-test', (el) => { el.disabled = !state.sounds.on; });
    set('#ap-music-on', (el) => { el.checked = state.music.on; });
    set('#ap-music-mood', (el) => { el.value = state.music.mood; });
    set('#ap-music-vol', (el) => { el.value = state.music.volume; });
    set('#ap-music-status', (el) => { el.textContent = state.music.on ? (playing ? el.dataset.playing : el.dataset.waiting) : el.dataset.off; });
  }
  function refreshCustomOption() {
    const opt = $('#ap-music-mood option[value="custom"]'), rm = $('#ap-music-remove');
    idbGet().then((b) => { if (opt) opt.hidden = opt.disabled = !b; if (rm) rm.hidden = !b; }).catch(() => { if (opt) opt.hidden = opt.disabled = true; if (rm) rm.hidden = true; });
  }
  function commit(opts) {
    save();
    if (window.LyrixTheme) window.LyrixTheme.reapply();   // data-bg / data-anim / data-click-fx / لون التمييز
    root.dataset.anim = reducedMq.matches ? 'off' : state.anim;
    if (!opts || opts.bg !== false) applyBackground();
    if (window.LyrixEmoji) window.LyrixEmoji.set(state.emojiSet);
    syncPanel();
  }
  if (dlg) {
    const open = document.getElementById('appearance-open');
    const closeBtn = $('#ap-close');
    function openDlg() { syncPanel(); refreshCustomOption(); if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', ''); sfx('open'); }
    function closeDlg() { sfx('close'); if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open'); if (open) open.focus(); }
    if (open) open.addEventListener('click', openDlg);
    if (closeBtn) closeBtn.addEventListener('click', closeDlg);
    dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDlg(); }); // نقر على الخلفية
    dlg.addEventListener('close', () => { if (open && document.activeElement === document.body) open.focus(); });

    dlg.addEventListener('change', (e) => {
      const t = e.target; if (!t || !t.name && !t.id) return;
      if (t.name === 'ap-theme') { if (window.LyrixTheme) window.LyrixTheme.setPreference(t.value); readColors(); syncPanel(); return; }
      if (t.name === 'ap-bg') { state.bg = Core.sanitize({ bg: t.value }).bg; commit(); return; }
      if (t.name === 'ap-anim') { state.anim = Core.sanitize({ anim: t.value }).anim; commit(); return; }
      if (t.name === 'ap-fscale') { state.fontScale = Core.sanitize({ fontScale: Number(t.value) }).fontScale; commit({ bg: false }); resize(); return; }
      if (t.name === 'ap-emoji') { state.emojiSet = Core.sanitize({ emojiSet: t.value }).emojiSet; commit({ bg: false }); return; }
      if (t.name === 'ap-density') { state.density = Core.sanitize({ density: t.value }).density; commit({ bg: false }); return; }
      if (t.id === 'ap-seasonal') { state.seasonal = t.checked ? 'auto' : 'off'; commit({ bg: false }); readColors(); return; }
      if (t.id === 'ap-sync') {
        if (t.checked) { try { localStorage.removeItem(SYNC_KEY); } catch (e) { /* ok */ } setMetaTs(Date.now()); push(); }
        else { try { localStorage.setItem(SYNC_KEY, 'off'); } catch (e) { /* ok */ } clearTimeout(pushTimer); fetch('/api/appearance', { method: 'DELETE', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf() } }).catch(() => {}); }
        return;
      }
      if (t.id === 'ap-font') { state.font = Core.sanitize({ font: t.value }).font; commit({ bg: false }); return; }
      if (t.name === 'ap-clickfx') { state.clickFx = Core.sanitize({ clickFx: t.value }).clickFx; commit({ bg: false }); return; }
      if (t.id === 'ap-hue-default') { state.accentHue = t.checked ? null : Number($('#ap-hue').value); commit({ bg: false }); readColors(); return; }
      if (t.id === 'ap-sounds-on') { state.sounds.on = t.checked; save(); if (t.checked) { ensureAudio(); sfx('success'); } syncPanel(); return; }
      if (t.id === 'ap-sound-pack') { state.sounds.pack = Core.sanitize({ sounds: { pack: t.value } }).sounds.pack; save(); sfx('toggle'); return; }
      if (t.id === 'ap-sound-hover') { state.sounds.hover = t.checked; save(); return; }
      if (t.id === 'ap-music-on') { setMusicOn(t.checked); return; }
      if (t.id === 'ap-music-mood') { state.music.mood = Core.sanitize({ music: { mood: t.value } }).music.mood; save(); if (state.music.on) { musicStop(); setTimeout(musicStart, 900); } return; }
    });
    dlg.addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset && t.dataset.custom) {
        state.custom = Core.sanitizeCustom(Object.assign({}, state.custom, { [t.dataset.custom]: t.value }));
        if (window.LyrixTheme && window.LyrixTheme.getPreference() !== 'custom') window.LyrixTheme.setPreference('custom');
        commit({ bg: false }); readColors(); return;
      }
      if (t.id === 'ap-hue') { state.accentHue = Core.sanitize({ accentHue: Number(t.value) }).accentHue; commit({ bg: false }); readColors(); }
      else if (t.id === 'ap-sound-vol') { state.sounds.volume = Core.sanitize({ sounds: { volume: Number(t.value) } }).sounds.volume; setSfxVolume(); save(); }
      else if (t.id === 'ap-music-vol') { state.music.volume = Core.sanitize({ music: { volume: Number(t.value) } }).music.volume; setMusicVolume(); save(); }
    });
    const test = $('#ap-sound-test'); if (test) test.addEventListener('click', () => sfx('success'));
    const file = $('#ap-music-file');
    if (file) file.addEventListener('change', async () => {
      const f = file.files && file.files[0]; file.value = '';
      const msg = $('#ap-music-msg'); if (msg) msg.textContent = '';
      if (!f) return;
      if (!/^audio\//.test(f.type) || f.size > MAX_FILE) { if (msg) msg.textContent = msg.dataset.invalid; return; }
      try { await idbPut(f); } catch (err) { if (msg) msg.textContent = msg.dataset.failed; return; }
      state.music.mood = 'custom'; state.music.on = true; save(); refreshCustomOption();
      const sel = $('#ap-music-mood'); if (sel) sel.value = 'custom';
      musicStop(); setTimeout(musicStart, 200);
    });
    const rm = $('#ap-music-remove');
    if (rm) rm.addEventListener('click', async () => {
      await idbDel().catch(() => {});
      if (state.music.mood === 'custom') { state.music.mood = 'calm'; save(); if (state.music.on) { musicStop(); setTimeout(musicStart, 900); } }
      refreshCustomOption(); syncPanel();
    });
    const cmsg = (key) => { const m = $('#ap-custom-msg'); if (m) m.textContent = key ? m.dataset[key] : ''; };
    const exp = $('#ap-custom-export');
    if (exp) exp.addEventListener('click', () => { const ta = $('#ap-custom-json'); ta.value = JSON.stringify({ lyrixTheme: 1, colors: state.custom }); ta.select(); cmsg('exported'); });
    const imp = $('#ap-custom-import');
    if (imp) imp.addEventListener('click', () => {
      const raw = ($('#ap-custom-json').value || '').trim();
      let obj = null;
      if (raw.length > 0 && raw.length <= 600) { try { obj = JSON.parse(raw); } catch (e) { obj = null; } }
      const c = obj && typeof obj === 'object' ? (obj.colors && typeof obj.colors === 'object' ? obj.colors : obj) : null;
      const okAll = c && ['bg', 'text', 'accent1', 'accent2'].every((k) => typeof c[k] === 'string' && /^#[0-9a-fA-F]{6}$/.test(c[k]));
      if (!okAll) { cmsg('invalid'); return; }
      state.custom = Core.sanitizeCustom(c);
      if (window.LyrixTheme) window.LyrixTheme.setPreference('custom');
      commit({ bg: false }); readColors(); cmsg('imported');
    });
    const crs = $('#ap-custom-reset');
    if (crs) crs.addEventListener('click', () => { state.custom = Core.sanitizeCustom(null); commit({ bg: false }); readColors(); cmsg(null); });
    const easy = $('#ap-preset-easy');
    if (easy) easy.addEventListener('click', () => { Object.assign(state, { font: 'atkinson', fontScale: 110, density: 'spacious', anim: 'subtle', clickFx: 'none' }); commit(); resize(); });
    const reset = $('#ap-reset');
    if (reset) reset.addEventListener('click', () => {
      musicStop(); state = Core.sanitize(null); save();
      if (window.LyrixTheme) window.LyrixTheme.setPreference('system');
      commit(); setSfxVolume(); reflectMusic();
    });
  }

  root.dataset.anim = reducedMq.matches ? 'off' : root.dataset.anim || state.anim;
  applyBackground(); reflectMusic(); armAutostart();
  pull();
  window.LyrixAppearance = { getState: () => JSON.parse(JSON.stringify(state)), isMusicPlaying: () => playing, audioState: () => (ac ? ac.state : 'none') };
})();
