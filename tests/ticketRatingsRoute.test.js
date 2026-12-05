'use strict';
const register = require('../dashboard/routes/admin/engagement');

test('GET /admin/tickets/ratings يمرّر req.guildId لكل استعلام ويعرض القالب الصحيح', () => {
  const handlers = {};
  const router = { get: (p, h) => { handlers[p] = h; }, post: () => {} };
  const seen = [];
  const db = new Proxy({ TICKET_PRIORITIES: ['low'], getAverageTicketRating: (g) => { seen.push(g); return { average: 4, count: 1 }; },
    getTicketRatingDistribution: (g) => { seen.push(g); return { 1: 0, 2: 0, 3: 0, 4: 1, 5: 0 }; },
    getGuildTicketSurveys: (g) => { seen.push(g); return []; } }, { get: (t, k) => (k in t ? t[k] : () => {}) });
  register(router, { db, discordApi: {}, setFlash: () => {}, broadcast: () => {} });
  const res = { locals: { t: (k) => k }, render: jest.fn() };
  handlers['/admin/tickets/ratings']({ guildId: 'G1', session: {}, query: {} }, res);
  expect(seen).toEqual(['G1', 'G1', 'G1']);
  expect(res.render.mock.calls[0][0]).toBe('admin/ticket-ratings');
});
