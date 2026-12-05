'use strict';
jest.mock('../utils/database', () => new Proxy({}, { get: (_t, key) => (key === '__esModule' ? false : jest.fn()) }));
const fs = require('fs');
const path = require('path');
const { dashboardHomeFor } = require('../dashboard/services/dashboardHome');
const { TIER } = require('../dashboard/services/rbac');

const req = (over = {}) => ({ session: { user: { id: '1' }, activeGuildId: 'G' }, userTier: { tier: 'member' }, ...over });

test('القيم مطابقة لثوابت rbac.TIER', () => {
  expect(dashboardHomeFor(req({ userTier: { tier: TIER.ADMIN } }))).toBe('/admin');
  expect(dashboardHomeFor(req({ userTier: { tier: TIER.STAFF } }))).toBe('/staff');
  expect(dashboardHomeFor(req({ userTier: { tier: TIER.MEMBER } }))).toBe('/profile');
  expect(dashboardHomeFor(req({ userTier: { tier: TIER.GUEST } }))).toBe('/profile');
});
test('بلا دخول: يذهب لتسجيل الدخول، وبلا سيرفر نشط: لاختيار السيرفر', () => {
  expect(dashboardHomeFor({ session: {} })).toBe('/auth/discord');
  expect(dashboardHomeFor({})).toBe('/auth/discord');
  expect(dashboardHomeFor(req({ session: { user: { id: '1' } } }))).toBe('/servers');
});
test('بلا رتبة محسوبة: الأقل صلاحية (/profile)', () => {
  expect(dashboardHomeFor(req({ userTier: undefined }))).toBe('/profile');
});
test('كل مسارات اختيار/تبديل السيرفر في member.js تعيد التوجيه إلى /dashboard لا إلى "/"', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'routes', 'member.js'), 'utf8');
  expect(src).not.toMatch(/res\.redirect\('\/'\)/);
  expect((src.match(/res\.redirect\('\/dashboard'\)/g) || []).length).toBe(3);
  const server = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'server.js'), 'utf8');
  expect(server).toContain("app.get('/dashboard'");
});
