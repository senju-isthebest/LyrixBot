(function () {
  const backdrop = document.getElementById('cmdk-backdrop');
  const box = document.getElementById('cmdk-box');
  const input = document.getElementById('cmdk-input');
  const resultsEl = document.getElementById('cmdk-results');
  const emptyEl = document.getElementById('cmdk-empty');
  if (!backdrop || !box || !input || !resultsEl) return;

  let items = [];
  let filtered = [];
  let activeIndex = 0;
  let previouslyFocusedElement = null; // لاستعادة التركيز بعد الإغلاق (نفس منطق confirm-modal.js)

  function collectItems() {
    return Array.from(document.querySelectorAll('.nav-link[href]'))
      .map((el) => ({
        label: el.dataset.label || (el.textContent || '').trim().replace(/\s+/g, ' '),
        href: el.getAttribute('href'),
      }))
      .filter((it, idx, arr) => it.href && arr.findIndex((x) => x.href === it.href) === idx); // إزالة تكرار
  }

  function render() {
    resultsEl.innerHTML = '';
    if (filtered.length === 0) {
      emptyEl.style.display = 'block';
      return;
    }
    emptyEl.style.display = 'none';
    filtered.slice(0, 30).forEach((item, idx) => {
      const row = document.createElement('a');
      row.href = item.href;
      row.className = 'cmdk-item' + (idx === activeIndex ? ' active' : '');
      row.innerHTML = `<span class="cmdk-item-icon">→</span><span>${item.label}</span>`;
      row.addEventListener('mouseenter', () => { activeIndex = idx; render(); });
      resultsEl.appendChild(row);
    });
  }

  function filterItems(query) {
    const q = query.trim().toLowerCase();
    filtered = q ? items.filter((it) => it.label.toLowerCase().includes(q)) : items;
    activeIndex = 0;
    render();
  }

  function open() {
    previouslyFocusedElement = document.activeElement;
    items = collectItems();
    filtered = items;
    activeIndex = 0;
    input.value = '';
    backdrop.classList.add('open');
    render();
    setTimeout(() => input.focus(), 10);
  }

  function close() {
    backdrop.classList.remove('open');
    if (previouslyFocusedElement && typeof previouslyFocusedElement.focus === 'function') {
      previouslyFocusedElement.focus();
    }
    previouslyFocusedElement = null;
  }

  document.addEventListener('keydown', (e) => {
    const isCmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
    if (isCmdK) {
      e.preventDefault();
      backdrop.classList.contains('open') ? close() : open();
      return;
    }
    if (!backdrop.classList.contains('open')) return;
    if (e.key === 'Escape') { close(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); activeIndex = Math.min(activeIndex + 1, filtered.length - 1); render(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); activeIndex = Math.max(activeIndex - 1, 0); render(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = filtered[activeIndex];
      if (chosen) window.location.href = chosen.href;
    }
  });

  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  input.addEventListener('input', () => filterItems(input.value));
})();
