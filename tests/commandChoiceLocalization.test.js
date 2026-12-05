'use strict';
const { localizeCommand, loadCommandLocales } = require('../utils/commandLocalization');
const mk = () => ({ name: 'ticket', description: 'x', options: [{ name: 'priority', description: 'p', type: 1, options: [{ name: 'level', description: 'l', type: 3,
  choices: [{ name: '🟢 منخفضة', value: 'low' }, { name: '🔴 عاجلة', value: 'urgent' }] }] }] });

test('أسماء choices تُترجم لكل locale دون المساس بـ value', () => {
  const j = localizeCommand(mk(), loadCommandLocales());
  const c = j.options[0].options[0].choices;
  expect(c[0].value).toBe('low');
  expect(c[0].name_localizations['en-US']).toBe('🟢 Low');
  expect(c[1].name_localizations.fr).toBe('🔴 Urgente');
});
test('اسم خيار فارغ أو أطول من 100 يُسقَط مع تحذير', () => {
  const warns = [];
  const j = localizeCommand(mk(), { en: { 'ticket.priority.level#low': { name: '' }, 'ticket.priority.level#urgent': { name: 'x'.repeat(101) } } }, w => warns.push(w));
  expect(j.options[0].options[0].choices[0].name_localizations).toBe(undefined);
  expect(warns.length).toBe(2);
});
