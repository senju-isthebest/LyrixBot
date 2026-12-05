const fs = require('fs');
const ejs = require('ejs');

const VIEWS = { 'bot-profile': 'dashboard/views/admin/bot-profile.ejs', maintenance: 'dashboard/views/admin/maintenance.ejs' };
const locales = Object.fromEntries(['en', 'ar', 'fr'].map(l => [l, JSON.parse(fs.readFileSync(`dashboard/locales/${l}.json`, 'utf8'))]));

function render(name, lang) {
  const src = fs.readFileSync(VIEWS[name], 'utf8').replace(/<%- include\([^)]*\) %>/g, '');
  const t = k => (locales[lang][k] !== undefined ? locales[lang][k] : `MISSING:${k}`);
  return ejs.render(src, {
    t, csrfToken: 'x',
    currentProfile: { id: '1', avatar: 'a', username: 'Lyrix' },
    guildProfile: { display_name: 'Srv', accent_color: '#7f5af0' },
    requestHistory: [{ field: 'guild_name', old_value: 'a', new_value: 'b', requested_by: '2', status: 'failed', created_at: 'now' }],
    maintenance: { enabled: false, message: '' },
    dashboardNotice: { enabled: false, severity: 'info', message: '' },
    featureFlags: [],
  });
}

describe.each(Object.keys(VIEWS))('%s.ejs: بلا نص خام ولا مفاتيح ناقصة', name => {
  test('كل مفتاح t() مستخدم موجود بـ EN/AR/FR', () => {
    const keys = [...fs.readFileSync(VIEWS[name], 'utf8').matchAll(/\bt\('([^']+)'\)/g)].map(m => m[1]);
    const missing = [];
    for (const l of Object.keys(locales)) for (const k of keys) if (locales[l][k] === undefined) missing.push(`${l}:${k}`);
    expect(missing).toEqual([]);
  });
  test.each(['en', 'ar', 'fr'])('الرندر بـ %s ما فيه مفتاح ناقص', lang => {
    expect(render(name, lang)).not.toMatch(/MISSING:/);
  });
  test('رندر العربي ما فيه نص إنجليزي من هذي الصفحة، ورندر الإنجليزي ما فيه عربي', () => {
    const strip = h => h.replace(/<style[\s\S]*?<\/style>/g, '');
    expect(strip(render(name, 'en'))).not.toMatch(/[\u0600-\u06FF]/);
    const ar = strip(render(name, 'ar')).replace(/<[^>]*>/g, ' ');
    expect(ar).not.toMatch(/Server identity|Request history|Send for approval|Field|Requested by/);
  });
});
