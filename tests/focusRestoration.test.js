const fs = require('fs');
const path = require('path');
const vm = require('vm');

const CONFIRM_MODAL_SOURCE = fs.readFileSync(path.join(__dirname, '../dashboard/public/js/confirm-modal.js'), 'utf8');
const CMDK_SOURCE = fs.readFileSync(path.join(__dirname, '../dashboard/public/js/commandPalette.js'), 'utf8');

function makeFakeElement(overrides = {}) {
  const classes = new Set();
  const el = {
    _attrs: {},
    style: {},
    dataset: {},
    textContent: '',
    innerHTML: '',
    value: '',
    focusCallCount: 0,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle: (c) => { classes.has(c) ? classes.delete(c) : classes.add(c); return classes.has(c); },
    },
    setAttribute(k, v) { this._attrs[k] = v; },
    getAttribute(k) { return this._attrs[k]; },
    removeAttribute(k) { delete this._attrs[k]; },
    focus() { this.focusCallCount++; },
    addEventListener() {},
    querySelectorAll() { return []; },
    ...overrides,
  };
  return el;
}

describe('public/js/confirm-modal.js — استعادة التركيز بعد إغلاق المودال (بند الإتاحة)', () => {
  function run() {
    const triggerButton = makeFakeElement({ id: 'trigger-btn' });
    const backdrop = makeFakeElement({ id: 'confirm-modal-backdrop' });
    const modal = makeFakeElement({ id: 'confirm-modal' });
    const title = makeFakeElement({ id: 'confirm-modal-title' });
    const body = makeFakeElement({ id: 'confirm-modal-body' });
    const affected = makeFakeElement({ id: 'confirm-modal-affected' });
    const cancelBtn = makeFakeElement({ id: 'confirm-modal-cancel' });
    const confirmBtn = makeFakeElement({ id: 'confirm-modal-confirm' });

    const byId = { 'confirm-modal-backdrop': backdrop, 'confirm-modal': modal, 'confirm-modal-title': title,
      'confirm-modal-body': body, 'confirm-modal-affected': affected, 'confirm-modal-cancel': cancelBtn,
      'confirm-modal-confirm': confirmBtn };

    const keydownListeners = [];
    const sandbox = {
      document: {
        activeElement: triggerButton, // يمثّل: المستخدم كان مركّز على هذا الزر قبل فتح المودال
        getElementById: (id) => byId[id] || null,
        addEventListener: (evt, cb) => { if (evt === 'keydown') keydownListeners.push(cb); },
        removeEventListener: (evt, cb) => {
          if (evt === 'keydown') {
            const idx = keydownListeners.indexOf(cb);
            if (idx !== -1) keydownListeners.splice(idx, 1);
          }
        },
        querySelectorAll: () => [],
      },
      window: {},
    };
    vm.createContext(sandbox);
    vm.runInContext(CONFIRM_MODAL_SOURCE, sandbox);

    return { triggerButton, backdrop, modal, cancelBtn, confirmBtn, LyrixConfirm: sandbox.window.LyrixConfirm };
  }

  test('يحفظ العنصر المُركَّز قبل الفتح، ويعيد التركيز له بعد الإلغاء', async () => {
    const { triggerButton, cancelBtn, LyrixConfirm } = run();

    const promise = LyrixConfirm.ask({ title: 'حذف؟', body: 'لا يمكن التراجع' });
    expect(triggerButton.focusCallCount).toBe(0);

    cancelBtn.onclick();
    const result = await promise;

    expect(result).toBe(false);
    expect(triggerButton.focusCallCount).toBe(1); // التركيز رجع للزر اللي فتح المودال
  });

  test('يعيد التركيز أيضاً بعد التأكيد (مو فقط الإلغاء)', async () => {
    const { triggerButton, confirmBtn, LyrixConfirm } = run();

    const promise = LyrixConfirm.ask({ title: 'حذف؟' });
    confirmBtn.onclick();
    const result = await promise;

    expect(result).toBe(true);
    expect(triggerButton.focusCallCount).toBe(1);
  });

  test('يفتح المودال ويحرّك التركيز له فعلاً (modal.focus)', () => {
    const { modal, LyrixConfirm } = run();
    LyrixConfirm.ask({ title: 'حذف؟' });
    expect(modal.focusCallCount).toBe(1);
    expect(modal.getAttribute('tabindex')).toBe('-1');
  });
});

describe('public/js/confirm-modal.js — تعدّد اللغات: نصوص الأزرار الافتراضية (إصلاح خلال تدقيق الترجمة)', () => {
  function runWithDefaults(defaultAttrs) {
    const triggerButton = makeFakeElement({ id: 'trigger-btn' });
    const backdrop = makeFakeElement({ id: 'confirm-modal-backdrop' });
    const modal = makeFakeElement({ id: 'confirm-modal', _attrs: { ...defaultAttrs } });
    const title = makeFakeElement({ id: 'confirm-modal-title' });
    const body = makeFakeElement({ id: 'confirm-modal-body' });
    const affected = makeFakeElement({ id: 'confirm-modal-affected' });
    const cancelBtn = makeFakeElement({ id: 'confirm-modal-cancel' });
    const confirmBtn = makeFakeElement({ id: 'confirm-modal-confirm' });

    const byId = { 'confirm-modal-backdrop': backdrop, 'confirm-modal': modal, 'confirm-modal-title': title,
      'confirm-modal-body': body, 'confirm-modal-affected': affected, 'confirm-modal-cancel': cancelBtn,
      'confirm-modal-confirm': confirmBtn };

    const sandbox = {
      document: {
        activeElement: triggerButton,
        getElementById: (id) => byId[id] || null,
        addEventListener: () => {},
        removeEventListener: () => {},
        querySelectorAll: () => [],
      },
      window: {},
    };
    vm.createContext(sandbox);
    vm.runInContext(CONFIRM_MODAL_SOURCE, sandbox);
    return { cancelBtn, confirmBtn, title, LyrixConfirm: sandbox.window.LyrixConfirm };
  }

  test('يستخدم نصوص مترجَمة بالإنجليزية لما data-default-*-label تكون إنجليزية (صفحة بلغة en)', () => {
    const { cancelBtn, confirmBtn, title, LyrixConfirm } = runWithDefaults({
      'data-default-cancel-label': 'Cancel',
      'data-default-confirm-label': 'Confirm',
      'data-default-title': 'Confirm Action',
    });
    LyrixConfirm.ask({ body: 'This cannot be undone.' });

    expect(cancelBtn.textContent).toBe('Cancel');
    expect(confirmBtn.textContent).toBe('Confirm');
    expect(title.textContent).toContain('Confirm Action');
    expect(cancelBtn.textContent).not.toBe('إلغاء');
    expect(confirmBtn.textContent).not.toBe('تأكيد');
  });

  test('يستخدم نصوص فرنسية لما الصفحة بلغة fr', () => {
    const { cancelBtn, confirmBtn, LyrixConfirm } = runWithDefaults({
      'data-default-cancel-label': 'Annuler',
      'data-default-confirm-label': 'Confirmer',
      'data-default-title': "Confirmer l'action",
    });
    LyrixConfirm.ask({ body: 'Action irréversible.' });

    expect(cancelBtn.textContent).toBe('Annuler');
    expect(confirmBtn.textContent).toBe('Confirmer');
  });

  test('تسمية صريحة من المستدعي (cancelLabel/confirmLabel) لسا تتغلّب على الافتراضي', () => {
    const { cancelBtn, confirmBtn, LyrixConfirm } = runWithDefaults({
      'data-default-cancel-label': 'Cancel', 'data-default-confirm-label': 'Confirm',
    });
    LyrixConfirm.ask({ body: '...', cancelLabel: 'رجوع', confirmLabel: 'احذف نهائياً' });

    expect(cancelBtn.textContent).toBe('رجوع');
    expect(confirmBtn.textContent).toBe('احذف نهائياً');
  });
});

describe('public/js/commandPalette.js — استعادة التركيز بعد الإغلاق بـ Escape', () => {
  function run() {
    const triggerElement = makeFakeElement({ id: 'some-nav-link' });
    const backdrop = makeFakeElement({ id: 'cmdk-backdrop' });
    const box = makeFakeElement({ id: 'cmdk-box' });
    const input = makeFakeElement({ id: 'cmdk-input' });
    const resultsEl = makeFakeElement({ id: 'cmdk-results' });
    const emptyEl = makeFakeElement({ id: 'cmdk-empty' });

    const byId = { 'cmdk-backdrop': backdrop, 'cmdk-box': box, 'cmdk-input': input,
      'cmdk-results': resultsEl, 'cmdk-empty': emptyEl };

    const keydownListeners = [];
    const sandbox = {
      document: {
        activeElement: triggerElement,
        getElementById: (id) => byId[id] || null,
        querySelectorAll: () => [],
        createElement: () => makeFakeElement(),
        addEventListener: (evt, cb) => { if (evt === 'keydown') keydownListeners.push(cb); },
      },
      window: { location: { href: '' } },
      setTimeout: (fn) => fn(),
    };
    vm.createContext(sandbox);
    vm.runInContext(CMDK_SOURCE, sandbox);

    return { triggerElement, backdrop, input, fireKeydown: (e) => keydownListeners.forEach((cb) => cb(e)) };
  }

  test('فتح بـ Ctrl+K ثم إغلاق بـ Escape يعيد التركيز لمكانه الأصلي', () => {
    const { triggerElement, backdrop, input, fireKeydown } = run();

    fireKeydown({ metaKey: false, ctrlKey: true, key: 'k', preventDefault: () => {} });
    expect(backdrop.classList.contains('open')).toBe(true);
    expect(input.focusCallCount).toBe(1);
    expect(triggerElement.focusCallCount).toBe(0);

    fireKeydown({ key: 'Escape', preventDefault: () => {} });
    expect(backdrop.classList.contains('open')).toBe(false);
    expect(triggerElement.focusCallCount).toBe(1);
  });
});
