/**
 * createHandler — universal HTTP handler for BackendKit apps.
 *
 * Returns a standard `fetch(Request): Promise<Response>` function that runs
 * unchanged on Node.js 18+, Deno, Supabase Edge Functions, and Cloudflare
 * Workers. No framework required.
 *
 * Usage:
 *   const handler = createHandler([
 *     ['GET',    /^\/items$/,              async ({ instanceId, query }) => { ... }],
 *     ['POST',   /^\/items$/,              async ({ instanceId, body })  => { ... }],
 *     ['GET',    /^\/items\/(?<id>[^/]+)$/, async ({ instanceId, params }) => { ... }],
 *     ['PATCH',  /^\/items\/(?<id>[^/]+)$/, async ({ instanceId, params, body }) => { ... }],
 *     ['DELETE', /^\/items\/(?<id>[^/]+)$/, async ({ instanceId, params }) => { ... }],
 *   ])
 *
 * Each handler receives:
 *   { instanceId, params, query, body, request }
 *
 * Each handler returns an object with at least { data } or { status, data }.
 * Missing status defaults to 200. The object is serialised to JSON as-is.
 *
 * @param {Array<[string, RegExp, function]>} routes
 * @returns {(request: Request) => Promise<Response>}
 */
export function createHandler(routes) {
  const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Bk-Instance',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS'
  }

  function json(status, data) {
    // 204 / 304 responses must not carry a body
    const noBody = status === 204 || status === 304
    return new Response(noBody ? null : JSON.stringify(data), {
      status,
      headers: noBody ? CORS : { 'Content-Type': 'application/json', ...CORS }
    })
  }

  return async function handler(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS })
    }

    const url = new URL(request.url)
    // crypto.randomUUID() is a global in Node 18+, Deno, and CF Workers
    const instanceId = request.headers.get('x-bk-instance') ?? crypto.randomUUID()

    for (const [method, pattern, fn] of routes) {
      if (request.method !== method) continue
      const match = url.pathname.match(pattern)
      if (!match) continue

      let body = {}
      if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
        try { body = await request.clone().json() } catch { body = {} }
      }

      try {
        const result = await fn({
          instanceId,
          params: match.groups ?? {},
          query: url.searchParams,
          body,
          request
        })
        const status = result.status ?? 200
        return json(status, result)
      } catch (err) {
        console.error(`[BackendKit] Route ${method} ${url.pathname} threw:`, err)
        return json(500, { error: 'Internal server error' })
      }
    }

    return json(404, { error: 'Not found' })
  }
}
