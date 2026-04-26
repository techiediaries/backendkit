import { describe, it, expect } from 'vitest'
import { createHandler } from '../../src/handler.js'

// ── helpers ───────────────────────────────────────────────────────────────────

function makeRequest(method, path, { body, instanceId } = {}) {
  const url = `http://localhost${path}`
  const headers = { 'Content-Type': 'application/json' }
  if (instanceId) headers['x-bk-instance'] = instanceId
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  })
}

async function call(handler, method, path, opts = {}) {
  const req = makeRequest(method, path, opts)
  const res = await handler(req)
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  return { status: res.status, data, headers: res.headers }
}

// ── basic routing ─────────────────────────────────────────────────────────────

describe('createHandler routing', () => {
  const handler = createHandler([
    ['GET',    /^\/items$/,              async () => ({ data: ['a', 'b'] })],
    ['POST',   /^\/items$/,              async ({ body }) => ({ status: 201, data: body })],
    ['GET',    /^\/items\/(?<id>[^/]+)$/, async ({ params }) => ({ data: { id: params.id } })],
    ['PATCH',  /^\/items\/(?<id>[^/]+)$/, async ({ params, body }) => ({ data: { id: params.id, ...body } })],
    ['DELETE', /^\/items\/(?<id>[^/]+)$/, async () => ({ status: 204, data: null })],
  ])

  it('GET /items → 200 with data', async () => {
    const { status, data } = await call(handler, 'GET', '/items')
    expect(status).toBe(200)
    expect(data.data).toEqual(['a', 'b'])
  })

  it('POST /items → 201 with echoed body', async () => {
    const { status, data } = await call(handler, 'POST', '/items', { body: { title: 'x' } })
    expect(status).toBe(201)
    expect(data.data).toEqual({ title: 'x' })
  })

  it('GET /items/:id → params.id extracted', async () => {
    const { data } = await call(handler, 'GET', '/items/abc123')
    expect(data.data.id).toBe('abc123')
  })

  it('PATCH /items/:id → params + body merged', async () => {
    const { data } = await call(handler, 'PATCH', '/items/42', { body: { title: 'new' } })
    expect(data.data).toEqual({ id: '42', title: 'new' })
  })

  it('DELETE /items/:id → 204', async () => {
    const { status } = await call(handler, 'DELETE', '/items/42')
    expect(status).toBe(204)
  })

  it('unknown route → 404', async () => {
    const { status } = await call(handler, 'GET', '/unknown')
    expect(status).toBe(404)
  })

  it('wrong method → 404', async () => {
    const { status } = await call(handler, 'PUT', '/items')
    expect(status).toBe(404)
  })
})

// ── CORS ──────────────────────────────────────────────────────────────────────

describe('createHandler CORS', () => {
  const handler = createHandler([
    ['GET', /^\/$/, async () => ({ data: 'ok' })]
  ])

  it('OPTIONS → 204 with CORS headers', async () => {
    const req = new Request('http://localhost/', { method: 'OPTIONS' })
    const res = await handler(req)
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
  })

  it('GET → CORS headers present on every response', async () => {
    const { headers } = await call(handler, 'GET', '/')
    expect(headers.get('access-control-allow-origin')).toBe('*')
  })

  it('Content-Type is application/json', async () => {
    const { headers } = await call(handler, 'GET', '/')
    expect(headers.get('content-type')).toContain('application/json')
  })
})

// ── instanceId ────────────────────────────────────────────────────────────────

describe('createHandler instanceId', () => {
  let captured = null
  const handler = createHandler([
    ['GET', /^\/$/, async ({ instanceId }) => { captured = instanceId; return { data: instanceId } }]
  ])

  it('reads X-Bk-Instance header', async () => {
    await call(handler, 'GET', '/', { instanceId: 'my-uuid' })
    expect(captured).toBe('my-uuid')
  })

  it('generates a random UUID when header is missing', async () => {
    await call(handler, 'GET', '/')
    expect(typeof captured).toBe('string')
    expect(captured).toMatch(/^[0-9a-f-]{36}$/)
  })
})

// ── query params ──────────────────────────────────────────────────────────────

describe('createHandler query params', () => {
  const handler = createHandler([
    ['GET', /^\/search$/, async ({ query }) => ({ data: { q: query.get('q'), page: query.get('page') } })]
  ])

  it('query params passed as URLSearchParams', async () => {
    const { data } = await call(handler, 'GET', '/search?q=hello&page=2')
    expect(data.data.q).toBe('hello')
    expect(data.data.page).toBe('2')
  })
})

// ── status defaults ───────────────────────────────────────────────────────────

describe('createHandler status defaults', () => {
  const handler = createHandler([
    ['GET', /^\/no-status$/, async () => ({ data: 'hi' })],
    ['GET', /^\/with-status$/, async () => ({ status: 202, data: 'accepted' })],
  ])

  it('missing status defaults to 200', async () => {
    const { status } = await call(handler, 'GET', '/no-status')
    expect(status).toBe(200)
  })

  it('explicit status is used', async () => {
    const { status } = await call(handler, 'GET', '/with-status')
    expect(status).toBe(202)
  })
})

// ── error handling ────────────────────────────────────────────────────────────

describe('createHandler error handling', () => {
  const handler = createHandler([
    ['GET', /^\/boom$/, async () => { throw new Error('kaboom') }]
  ])

  it('thrown error → 500 with generic message', async () => {
    const { status, data } = await call(handler, 'GET', '/boom')
    expect(status).toBe(500)
    expect(data.error).toBe('Internal server error')
  })
})
