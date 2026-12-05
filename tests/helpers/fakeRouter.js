function createFakeRouter() {
  const routes = {};
  const reg = (method) => (path, ...handlers) => { routes[`${method.toUpperCase()} ${path}`] = handlers[handlers.length - 1]; };
  return { routes, get: reg('get'), post: reg('post'), put: reg('put'), patch: reg('patch'), delete: reg('delete') };
}

function createFakeRes(locals = {}) {
  const res = {
    statusCode: 200, body: undefined, redirectedTo: null, rendered: null,
    locals: { t: (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k), ...locals },
    status(code) { this.statusCode = code; return this; },
    json(b) { this.body = b; return this; },
    redirect(to) { this.redirectedTo = to; return this; },
    render(view, data) { this.rendered = { view, data }; return this; },
    send(b) { this.body = b; return this; },
  };
  return res;
}

async function invoke(router, key, { params = {}, body = {}, query = {}, guildId = 'guild-A', ctx } = {}) {
  const handler = router.routes[key];
  if (!handler) throw new Error(`route not registered: ${key} (have: ${Object.keys(router.routes).join(', ')})`);
  const req = { params, body, query, guildId, session: { user: { id: 'admin-1' } }, method: key.split(' ')[0], path: key.split(' ')[1], lang: 'en' };
  const res = createFakeRes();
  await handler(req, res, (err) => { if (err) throw err; });
  return { req, res };
}

module.exports = { createFakeRouter, createFakeRes, invoke };
