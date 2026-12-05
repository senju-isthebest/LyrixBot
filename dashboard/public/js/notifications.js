(function () {
  const csrfToken = document.querySelector('meta[name="csrf-token"]')?.content;
  const bell = document.getElementById('notif-bell');
  const panel = document.getElementById('notif-panel');
  const badge = document.getElementById('notif-badge');
  const list = document.getElementById('notif-list');
  const toastStack = document.getElementById('toast-stack');
  const markReadBtn = document.getElementById('notif-mark-read');

  if (!bell) return; // مو مسجّل دخول

  function showToast(title, body, level) {
    const el = document.createElement('div');
    el.className = `toast glass ${level || 'info'}`;
    const b = document.createElement('b');
    b.textContent = title;
    el.appendChild(b);
    if (body) {
      const bodyEl = document.createElement('div');
      bodyEl.style.cssText = 'color:var(--text-2);font-size:.8rem;margin-top:4px';
      bodyEl.textContent = body;
      el.appendChild(bodyEl);
    }
    toastStack.appendChild(el);
    setTimeout(() => el.remove(), 6000);
  }

  function renderNotifications(items) {
    list.innerHTML = ''; // إعادة تعيين آمنة
    if (!items.length) {
      const empty = document.createElement('div');
      empty.style.cssText = 'color:var(--text-2);font-size:.85rem;padding:10px';
      empty.textContent = window.LYRIX_I18N.empty;
      list.appendChild(empty);
      return;
    }
    items.forEach(n => {
      const item = document.createElement('div');
      item.className = `notif-item ${n.level}${n.is_read ? '' : ' unread'}`;
      const b = document.createElement('b');
      b.textContent = n.title;
      item.appendChild(b);
      if (n.body) {
        const body = document.createElement('div');
        body.textContent = n.body;
        item.appendChild(body);
      }
      list.appendChild(item);
    });
  }

  let prefs = { minLevel: 'all', muted: false };
  const RANK = { info: 0, success: 0, warning: 1, error: 2 };
  const MIN_RANK = { all: 0, warning: 1, error: 2 };

  async function refreshNotifications() {
    try {
      const res = await fetch('/api/notifications');
      const data = await res.json();
      if (data.prefs) prefs = data.prefs;
      renderNotifications(data.notifications);
      badge.textContent = data.unread;
      badge.style.display = data.unread > 0 ? 'block' : 'none';
    } catch { /* ignore */ }
  }

  bell.addEventListener('click', () => {
    const isOpen = panel.classList.toggle('open');
    bell.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) refreshNotifications();
  });

  function closePanel() {
    panel.classList.remove('open');
    bell.setAttribute('aria-expanded', 'false');
  }

  document.addEventListener('click', (e) => {
    if (!panel.contains(e.target) && !bell.contains(e.target)) closePanel();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel.classList.contains('open')) {
      closePanel();
      bell.focus(); // استعادة التركيز لزر الجرس بدل ما يضيع بعد Escape
    }
  });

  markReadBtn?.addEventListener('click', async () => {
    await fetch('/api/notifications/read', { method: 'POST', headers: { 'X-CSRF-Token': csrfToken } });
    refreshNotifications();
  });

  if ('Notification' in window && Notification.permission === 'default') {
    bell.addEventListener('click', () => Notification.requestPermission(), { once: true });
  }

  try {
    const es = new EventSource('/api/stream');
    es.addEventListener('notification', (e) => {
      const n = JSON.parse(e.data);
      refreshNotifications();
      if (prefs.muted || (RANK[n.level] ?? 0) < (MIN_RANK[prefs.minLevel] ?? 0)) return;
      showToast(n.title, n.body, n.level);

      if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
        new Notification(n.title, { body: n.body || '', icon: '/icons/icon-192.png' });
      }
    });
  } catch { }

  refreshNotifications();
  setInterval(refreshNotifications, 30000);
})();
