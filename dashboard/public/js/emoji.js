(function () {
  'use strict';
  const Core = window.LyrixAppearanceCore;
  if (!Core || !Core.EMOJI_MAP || !document.body) return;
  const SPRITE = '/emoji/lyrix.svg';
  const NS = 'http://www.w3.org/2000/svg';
  const MAP = Core.EMOJI_MAP;
  const SKIP = 'script,style,textarea,input,select,option,code,pre,svg,title,noscript,[contenteditable],[contenteditable="true"],[data-no-emoji],.lx-emoji';

  const keys = Object.keys(MAP).sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const RX = new RegExp('(?<![\\u200D])(?:' + keys.join('|') + ')\\uFE0F?(?![\\u200D\\uFE0E\\u{1F3FB}-\\u{1F3FF}\\u20E3])', 'gu');

  let current = 'lyrix';
  let observer = null;
  let queue = [];
  let scheduled = false;

  function symbolFor(ch) {
    const base = ch.replace(/️/g, '');
    return Object.prototype.hasOwnProperty.call(MAP, base) ? MAP[base] : null;
  }

  function makeNode(ch, name) {
    const span = document.createElement('span');
    span.className = 'lx-emoji';
    span.setAttribute('role', 'img');
    span.setAttribute('aria-label', ch);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const use = document.createElementNS(NS, 'use');
    use.setAttribute('href', SPRITE + '#' + name);
    svg.appendChild(use);
    const t = document.createElement('span');
    t.className = 'lx-emoji-t';
    t.setAttribute('aria-hidden', 'true');
    t.appendChild(document.createTextNode(ch));
    span.appendChild(svg);
    span.appendChild(t);
    return span;
  }

  function replaceInText(node) {
    const text = node.nodeValue;
    if (!text || text.length > 20000) return;
    RX.lastIndex = 0;
    if (!RX.test(text)) return;
    RX.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0, m, any = false;
    while ((m = RX.exec(text)) !== null) {
      const name = symbolFor(m[0]);
      if (!name) continue;
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      frag.appendChild(makeNode(m[0], name));
      last = m.index + m[0].length; any = true;
    }
    if (!any) return;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }

  function skipped(el) { return !el || (el.closest && el.closest(SKIP)); }

  function scan(rootNode) {
    if (current !== 'lyrix' || !rootNode) return;
    if (rootNode.nodeType === 3) { if (!skipped(rootNode.parentElement)) replaceInText(rootNode); return; }
    if (rootNode.nodeType !== 1 || skipped(rootNode)) return;
    const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT, {
      acceptNode(n) { return skipped(n.parentElement) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; },
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(replaceInText);
  }

  function flush() {
    scheduled = false;
    const q = queue; queue = [];
    q.forEach((n) => { if (n.isConnected) scan(n); });
  }
  function enqueue(n) {
    queue.push(n);
    if (!scheduled) { scheduled = true; (window.requestAnimationFrame || setTimeout)(flush); }
  }

  function observe() {
    if (observer || typeof MutationObserver === 'undefined') return;
    observer = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'characterData') enqueue(m.target);
        else m.addedNodes.forEach((n) => { if (n.nodeType === 1 || n.nodeType === 3) enqueue(n); });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  function revert() {
    document.querySelectorAll('.lx-emoji').forEach((el) => {
      const t = el.querySelector('.lx-emoji-t');
      el.replaceWith(document.createTextNode(t ? t.textContent : (el.getAttribute('aria-label') || '')));
    });
    document.body.normalize();
  }

  function set(name) {
    const next = name === 'native' ? 'native' : 'lyrix';
    if (next === current && (next === 'native' || observer)) return current;
    current = next;
    document.documentElement.setAttribute('data-emoji', current);
    if (current === 'lyrix') { scan(document.body); observe(); } else revert();
    return current;
  }

  const attr = document.documentElement.getAttribute('data-emoji');
  current = attr === 'native' ? 'native' : 'lyrix';
  if (current === 'lyrix') { scan(document.body); observe(); }
  window.LyrixEmoji = { set, current: () => current, symbolFor, count: () => document.querySelectorAll('.lx-emoji').length };
})();
