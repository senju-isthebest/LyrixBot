const fs = require('fs');
const path = require('path');
const vm = require('vm');

const THEME_JS_SOURCE = fs.readFileSync(path.join(__dirname, '../dashboard/public/js/theme.js'), 'utf8');

function runThemeScript({ savedTheme = null, systemPrefersLight = false } = {}) {
  const store = new Map();
  if (savedTheme !== null) store.set('lyrix-theme', savedTheme);

  const mediaListeners = [];
  const fakeMediaQueryList = {
    matches: systemPrefersLight,
    addEventListener: (event, cb) => { if (event === 'change') mediaListeners.push(cb); },
  };

  let domReadyCallback = null;
  const fakeSelect = { value: null, listeners: {}, addEventListener(evt, cb) { this.listeners[evt] = cb; } };

  const sandbox = {
    document: {
      documentElement: { _attrs: {}, setAttribute(k, v) { this._attrs[k] = v; }, getAttribute(k) { return this._attrs[k]; } },
      addEventListener(evt, cb) { if (evt === 'DOMContentLoaded') domReadyCallback = cb; },
      getElementById: (id) => (id === 'theme-select' ? fakeSelect : null),
    },
    window: {
      matchMedia: () => fakeMediaQueryList,
    },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, v),
    },
  };
  sandbox.window.document = sandbox.document;
  vm.createContext(sandbox);
  vm.runInContext(THEME_JS_SOURCE, sandbox);

  return {
    getDataTheme: () => sandbox.document.documentElement.getAttribute('data-theme'),
    triggerDomReady: () => domReadyCallback && domReadyCallback(),
    select: fakeSelect,
    triggerSystemChange: (nowPrefersLight) => {
      fakeMediaQueryList.matches = nowPrefersLight;
      mediaListeners.forEach((cb) => cb());
    },
    getStoredValue: () => store.get('lyrix-theme'),
  };
}

describe('public/js/theme.js — Light/Dark/System (بند 3.2)', () => {
  test('بدون أي تفضيل محفوظ (أول زيارة): يحترم تفضيل نظام الزائر بدل فرض الوضع الداكن', () => {
    const light = runThemeScript({ savedTheme: null, systemPrefersLight: true });
    expect(light.getDataTheme()).toBe('light');

    const dark = runThemeScript({ savedTheme: null, systemPrefersLight: false });
    expect(dark.getDataTheme()).toBe('cyberpunk');
  });

  test('تفضيل محفوظ صريح (مثلاً void) يُطبَّق فوراً بدون أي ومضة — قبل DOMContentLoaded', () => {
    const env = runThemeScript({ savedTheme: 'void', systemPrefersLight: true });
    expect(env.getDataTheme()).toBe('void');
  });

  test('تفضيل "system" محفوظ صراحة: يتبع تفضيل النظام الحالي', () => {
    const env = runThemeScript({ savedTheme: 'system', systemPrefersLight: true });
    expect(env.getDataTheme()).toBe('light');
  });

  test('تغيير تفضيل النظام حياً أثناء وضع "system": يتحول data-theme بدون إعادة تحميل', () => {
    const env = runThemeScript({ savedTheme: 'system', systemPrefersLight: false });
    expect(env.getDataTheme()).toBe('cyberpunk');

    env.triggerSystemChange(true); // النظام صار يفضّل الفاتح الحين
    expect(env.getDataTheme()).toBe('light');

    env.triggerSystemChange(false);
    expect(env.getDataTheme()).toBe('cyberpunk');
  });

  test('تغيير تفضيل النظام حياً وهو على ثيم محدد صراحة (مو system): ما يتحرك إطلاقاً', () => {
    const env = runThemeScript({ savedTheme: 'slate', systemPrefersLight: false });
    expect(env.getDataTheme()).toBe('slate');

    env.triggerSystemChange(true);
    expect(env.getDataTheme()).toBe('slate');
  });

  test('اختيار المستخدم من القائمة المنسدلة يُحفَظ بـ localStorage ويُطبَّق فوراً', () => {
    const env = runThemeScript({ savedTheme: null, systemPrefersLight: false });
    env.triggerDomReady();
    expect(env.select.value).toBe('system'); // القيمة الافتراضية المعروضة بالقائمة تطابق التفضيل الفعلي

    env.select.value = 'light';
    env.select.listeners.change();

    expect(env.getDataTheme()).toBe('light');
    expect(env.getStoredValue()).toBe('light');
  });

  test('قيمة تالفة/غير معروفة محفوظة بـ localStorage: يرجع لتبعية النظام بأمان بدل التعطّل', () => {
    const env = runThemeScript({ savedTheme: 'not-a-real-theme', systemPrefersLight: true });
    expect(env.getDataTheme()).toBe('light');
  });
});
