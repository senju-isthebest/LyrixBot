(function () {
  let resolvePromise = null;
  let previouslyFocusedElement = null;

  function els() {
    return {
      backdrop: document.getElementById('confirm-modal-backdrop'),
      modal: document.getElementById('confirm-modal'),
      title: document.getElementById('confirm-modal-title'),
      body: document.getElementById('confirm-modal-body'),
      affected: document.getElementById('confirm-modal-affected'),
      cancelBtn: document.getElementById('confirm-modal-cancel'),
      confirmBtn: document.getElementById('confirm-modal-confirm'),
    };
  }

  function close(result) {
    const { backdrop, modal } = els();
    if (!backdrop) return;
    backdrop.classList.remove('open');
    modal.removeAttribute('tabindex');
    document.removeEventListener('keydown', onKeydown);

    if (previouslyFocusedElement && typeof previouslyFocusedElement.focus === 'function') {
      previouslyFocusedElement.focus();
    }
    previouslyFocusedElement = null;

    if (resolvePromise) { resolvePromise(result); resolvePromise = null; }
  }

  function onKeydown(e) {
    if (e.key === 'Escape') close(false);
    if (e.key === 'Tab') {
      const { modal } = els();
      const focusables = modal.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  function ask(opts) {
    const { backdrop, modal, title, body, affected, cancelBtn, confirmBtn } = els();
    if (!backdrop) {
      return Promise.resolve(window.confirm(opts.body || opts.title || 'Are you sure?'));
    }

    const defaultCancelLabel = modal.getAttribute('data-default-cancel-label') || 'Cancel';
    const defaultConfirmLabel = modal.getAttribute('data-default-confirm-label') || 'Confirm';
    const defaultTitle = modal.getAttribute('data-default-title') || 'Confirm Action';

    title.textContent = (opts.danger === false ? '' : '⚠️ ') + (opts.title || defaultTitle);
    body.textContent = opts.body || '';
    if (opts.affected) {
      affected.textContent = opts.affected;
      affected.style.display = '';
    } else {
      affected.style.display = 'none';
    }
    cancelBtn.textContent = opts.cancelLabel || defaultCancelLabel;
    confirmBtn.textContent = opts.confirmLabel || defaultConfirmLabel;
    confirmBtn.className = 'btn ' + (opts.danger === false ? 'primary' : 'danger');
    modal.classList.toggle('danger', opts.danger !== false);

    backdrop.classList.add('open');
    previouslyFocusedElement = document.activeElement;
    modal.setAttribute('tabindex', '-1');
    modal.focus();
    document.addEventListener('keydown', onKeydown);

    return new Promise((resolve) => {
      resolvePromise = resolve;
      cancelBtn.onclick = () => close(false);
      confirmBtn.onclick = () => close(true);
      backdrop.onclick = (e) => { if (e.target === backdrop) close(false); };
    });
  }

  window.LyrixConfirm = { ask };

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-confirm-title]').forEach((el) => {
      if (el.dataset.confirmBound) return;
      el.dataset.confirmBound = '1';

      const opts = {
        title: el.dataset.confirmTitle,
        body: el.dataset.confirmBody || '',
        affected: el.dataset.confirmAffected || '',
        confirmLabel: el.dataset.confirmLabel || undefined,
        danger: el.dataset.confirmDanger !== 'false',
      };

      if (el.tagName === 'FORM') {
        el.addEventListener('submit', function (e) {
          if (el.dataset.confirmed === '1') return; // already confirmed, let it through
          e.preventDefault();
          ask(opts).then((ok) => {
            if (ok) { el.dataset.confirmed = '1'; el.requestSubmit ? el.requestSubmit() : el.submit(); }
          });
        });
      } else {
        el.addEventListener('click', function (e) {
          e.preventDefault();
          ask(opts).then((ok) => { if (ok) window.location.href = el.href || '#'; });
        });
      }
    });
  });
})();
