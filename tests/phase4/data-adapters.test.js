import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createTursoAdapter } from '../../adapters/data/turso.js'
import { createSupabaseDataAdapter } from '../../adapters/data/supabase.js'
import { createPocketbaseDataAdapter } from '../../adapters/data/pocketbase.js'
import { createNeonAdapter } from '../../adapters/data/neon.js'

// ── fetch mock helpers ────────────────────────────────────────────────────────

function mockFetch(handler) {
  vi.stubGlobal('fetch', vi.fn(handler))
}

function ok(data, status = 200, extraHeaders = {}) {
  const headers = { get: (k) => extraHeaders[k.toLowerCase()] ?? null }
  return Promise.resolve({ ok: true, status, headers, json: async () => data })
}

function okWithRange(data, total, page = 1, perPage = 20) {
  const last = Math.min(page * perPage, total) - 1
  const first = (page - 1) * perPage
  return ok(data, 200, { 'content-range': `${first}-${last}/${total}` })
}

function fail(status) {
  const headers = { get: () => null }
  return Promise.resolve({ ok: false, status, headers, json: async () => ({}) })
}

afterEach(() => vi.unstubAllGlobals())

// ── Turso ─────────────────────────────────────────────────────────────────────

describe('Turso adapter', () => {
  const adapter = createTursoAdapter({ url: 'https://db.turso.io', authToken: 'tok' })
  const rows = [{ id: '1', title: 'Hello' }]

  function tursoOk(rows) {
    return ok({ results: [{ response: { result: { rows } } }] })
  }

  it('list → SELECT query built correctly', async () => {
    mockFetch(() => tursoOk(rows))
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res.status).toBe(200)
    expect(res.data).toEqual(rows)
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(body.requests[0].stmt.sql).toMatch(/SELECT \* FROM posts/)
  })

  it('list with filters → WHERE clause parameterised', async () => {
    mockFetch(() => tursoOk([]))
    await adapter.query({ collection: 'posts', action: 'list', filters: { tag: 'js' } })
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(body.requests[0].stmt.sql).toMatch(/WHERE tag = \?/)
    expect(body.requests[0].stmt.args[0].value).toBe('js')
  })

  it('list with sort/page/perPage → ORDER BY + LIMIT + OFFSET', async () => {
    mockFetch(() => tursoOk([]))
    await adapter.query({ collection: 'posts', action: 'list', sort: 'date', page: 2, perPage: 5 })
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    const q = body.requests[0].stmt.sql
    expect(q).toMatch(/ORDER BY date/)
    expect(q).toMatch(/LIMIT 5 OFFSET 5/)
  })

  it('get → SELECT WHERE id=?', async () => {
    mockFetch(() => tursoOk(rows))
    const res = await adapter.query({ collection: 'posts', action: 'get', id: '1' })
    expect(res.data).toEqual(rows[0])
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(body.requests[0].stmt.sql).toMatch(/WHERE id = \?/)
  })

  it('create → INSERT returns new record', async () => {
    mockFetch(() => tursoOk([]))
    const res = await adapter.query({ collection: 'posts', action: 'create', body: { title: 'hi' } })
    expect(res.status).toBe(201)
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(body.requests[0].stmt.sql).toMatch(/INSERT INTO posts/)
  })

  it('update → UPDATE WHERE id=?', async () => {
    mockFetch(() => tursoOk([]))
    await adapter.query({ collection: 'posts', action: 'update', id: '1', body: { title: 'new' } })
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(body.requests[0].stmt.sql).toMatch(/UPDATE posts SET/)
    expect(body.requests[0].stmt.sql).toMatch(/WHERE id = \?/)
  })

  it('delete → DELETE WHERE id=?', async () => {
    mockFetch(() => tursoOk([]))
    await adapter.query({ collection: 'posts', action: 'delete', id: '1' })
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(body.requests[0].stmt.sql).toMatch(/DELETE FROM posts WHERE id = \?/)
  })

  it('network error → providerSignal: down', async () => {
    mockFetch(() => { throw new Error('network') })
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res.providerSignal).toBe('down')
  })

  it('429 response → providerSignal: rate_limited', async () => {
    mockFetch(() => fail(429))
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res.providerSignal).toBe('rate_limited')
  })

  it('healthCheck → SELECT 1 returns true', async () => {
    mockFetch(() => tursoOk([]))
    expect(await adapter.healthCheck()).toBe(true)
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(body.requests[0].stmt.sql).toBe('SELECT 1')
  })

  it('healthCheck fails → returns false', async () => {
    mockFetch(() => { throw new Error('network') })
    expect(await adapter.healthCheck()).toBe(false)
  })

  it('response shape matches BackendResponse', async () => {
    mockFetch(() => tursoOk(rows))
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res).toHaveProperty('status')
    expect(res).toHaveProperty('data')
  })
})

// ── Supabase Data ─────────────────────────────────────────────────────────────

describe('Supabase data adapter', () => {
  const adapter = createSupabaseDataAdapter({
    projectUrl: 'https://proj.supabase.co',
    anonKey: 'anon',
    serviceKey: 'service'
  })
  const record = { id: '1', title: 'Hello' }

  it('list → GET /rest/v1/{table}', async () => {
    mockFetch(() => ok([record]))
    await adapter.query({ collection: 'posts', action: 'list' })
    const url = vi.mocked(fetch).mock.calls[0][0]
    expect(url).toContain('/rest/v1/posts')
    expect(vi.mocked(fetch).mock.calls[0][1].method).toBe('GET')
  })

  it('list with filters → query string built correctly', async () => {
    mockFetch(() => ok([]))
    await adapter.query({ collection: 'posts', action: 'list', filters: { tag: 'js' } })
    const url = vi.mocked(fetch).mock.calls[0][0]
    expect(url).toContain('tag=eq.js')
  })

  it('get → GET /rest/v1/{table}?id=eq.{id}', async () => {
    mockFetch(() => ok([record]))
    const res = await adapter.query({ collection: 'posts', action: 'get', id: '1' })
    const url = vi.mocked(fetch).mock.calls[0][0]
    expect(url).toContain('id=eq.1')
    expect(res.data).toEqual(record)
  })

  it('create → POST /rest/v1/{table}', async () => {
    mockFetch(() => ok([record], 201))
    const res = await adapter.query({ collection: 'posts', action: 'create', body: record })
    expect(res.status).toBe(201)
    expect(vi.mocked(fetch).mock.calls[0][1].method).toBe('POST')
  })

  it('update → PATCH /rest/v1/{table}?id=eq.{id}', async () => {
    mockFetch(() => ok([record]))
    await adapter.query({ collection: 'posts', action: 'update', id: '1', body: { title: 'new' } })
    const [url, opts] = vi.mocked(fetch).mock.calls[0]
    expect(opts.method).toBe('PATCH')
    expect(url).toContain('id=eq.1')
  })

  it('delete → DELETE /rest/v1/{table}?id=eq.{id}', async () => {
    mockFetch(() => ok(null, 204))
    await adapter.query({ collection: 'posts', action: 'delete', id: '1' })
    const [url, opts] = vi.mocked(fetch).mock.calls[0]
    expect(opts.method).toBe('DELETE')
    expect(url).toContain('id=eq.1')
  })

  it('files collection → Storage API path used', async () => {
    mockFetch(() => ok({}))
    await adapter.query({ collection: 'files', action: 'get', id: 'avatar.png' })
    const url = vi.mocked(fetch).mock.calls[0][0]
    expect(url).toContain('/storage/v1/object/')
  })

  it('429 → providerSignal: rate_limited', async () => {
    mockFetch(() => fail(429))
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res.providerSignal).toBe('rate_limited')
  })

  it('network error → providerSignal: down', async () => {
    mockFetch(() => { throw new Error('network') })
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res.providerSignal).toBe('down')
  })

  it('apikey + Authorization headers sent', async () => {
    mockFetch(() => ok([]))
    await adapter.query({ collection: 'posts', action: 'list' })
    const headers = vi.mocked(fetch).mock.calls[0][1].headers
    expect(headers['apikey']).toBe('anon')
    expect(headers['Authorization']).toContain('Bearer')
  })

  it('healthCheck → GET /rest/v1/ returns true', async () => {
    mockFetch(() => ok({}))
    expect(await adapter.healthCheck()).toBe(true)
    const url = vi.mocked(fetch).mock.calls[0][0]
    expect(url).toContain('/rest/v1/')
  })

  it('list → meta.total from Content-Range header', async () => {
    mockFetch(() => okWithRange([record, record], 42))
    const res = await adapter.query({ collection: 'posts', action: 'list', page: 1, perPage: 20 })
    expect(res.meta?.total).toBe(42)
    expect(res.meta?.page).toBe(1)
    expect(res.meta?.perPage).toBe(20)
    expect(res.meta?.pages).toBe(3)
  })

  it('list → meta.total falls back to data.length when no Content-Range', async () => {
    mockFetch(() => ok([record]))
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res.meta?.total).toBe(1)
  })

  it('list → Prefer: count=exact header sent', async () => {
    mockFetch(() => ok([]))
    await adapter.query({ collection: 'posts', action: 'list' })
    const prefer = vi.mocked(fetch).mock.calls[0][1].headers['Prefer']
    expect(prefer).toContain('count=exact')
  })

  it('response shape matches BackendResponse', async () => {
    mockFetch(() => ok([record]))
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res).toHaveProperty('status')
    expect(res).toHaveProperty('data')
  })
})

// ── PocketBase Data ───────────────────────────────────────────────────────────

describe('PocketBase data adapter', () => {
  const adapter = createPocketbaseDataAdapter({
    url: 'https://pb.example.com',
    email: 'admin@x.com',
    password: 'pass'
  })
  const record = { id: '1', title: 'Hello' }

  it('list → GET /api/collections/{collection}/records', async () => {
    mockFetch(() => ok({ items: [record] }))
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    const url = vi.mocked(fetch).mock.calls[0][0]
    expect(url).toContain('/api/collections/posts/records')
    expect(res.data).toEqual([record])
  })

  it('list with filters → filter param built', async () => {
    mockFetch(() => ok({ items: [] }))
    await adapter.query({ collection: 'posts', action: 'list', filters: { tag: 'js' } })
    const url = vi.mocked(fetch).mock.calls[0][0]
    expect(url).toContain('filter=')
    expect(decodeURIComponent(url)).toContain('tag="js"')
  })

  it('get → GET /api/collections/{collection}/records/{id}', async () => {
    mockFetch(() => ok(record))
    const res = await adapter.query({ collection: 'posts', action: 'get', id: '1' })
    const url = vi.mocked(fetch).mock.calls[0][0]
    expect(url).toContain('/records/1')
    expect(res.data).toEqual(record)
  })

  it('create → POST /api/collections/{collection}/records', async () => {
    mockFetch(() => ok(record, 201))
    const res = await adapter.query({ collection: 'posts', action: 'create', body: { title: 'x' } })
    expect(vi.mocked(fetch).mock.calls[0][1].method).toBe('POST')
    expect(res.status).toBe(201)
  })

  it('update → PATCH /api/collections/{collection}/records/{id}', async () => {
    mockFetch(() => ok(record))
    await adapter.query({ collection: 'posts', action: 'update', id: '1', body: { title: 'new' } })
    const [url, opts] = vi.mocked(fetch).mock.calls[0]
    expect(opts.method).toBe('PATCH')
    expect(url).toContain('/records/1')
  })

  it('delete → DELETE /api/collections/{collection}/records/{id}', async () => {
    mockFetch(() => ok(null, 204))
    await adapter.query({ collection: 'posts', action: 'delete', id: '1' })
    const [url, opts] = vi.mocked(fetch).mock.calls[0]
    expect(opts.method).toBe('DELETE')
    expect(url).toContain('/records/1')
  })

  it('401 → re-authenticates and retries', async () => {
    let calls = 0
    mockFetch((url) => {
      calls++
      if (url.includes('auth-with-password')) return ok({ token: 'newtoken' })
      if (calls === 1) return fail(401)
      return ok({ items: [] })
    })
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(calls).toBeGreaterThanOrEqual(2)
    expect(res.status).toBe(200)
  })

  it('429 → providerSignal: rate_limited', async () => {
    mockFetch(() => fail(429))
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res.providerSignal).toBe('rate_limited')
  })

  it('network error → providerSignal: down', async () => {
    mockFetch(() => { throw new Error('network') })
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res.providerSignal).toBe('down')
  })

  it('healthCheck returns true on success', async () => {
    mockFetch(() => ok({ code: 200 }))
    expect(await adapter.healthCheck()).toBe(true)
  })

  it('healthCheck returns false on network error', async () => {
    mockFetch(() => { throw new Error('network') })
    expect(await adapter.healthCheck()).toBe(false)
  })

  it('list → meta.total from totalItems field', async () => {
    mockFetch(() => ok({ items: [record], totalItems: 57, totalPages: 3, page: 1, perPage: 20 }))
    const res = await adapter.query({ collection: 'posts', action: 'list', page: 1, perPage: 20 })
    expect(res.meta?.total).toBe(57)
    expect(res.meta?.pages).toBe(3)
    expect(res.meta?.page).toBe(1)
    expect(res.meta?.perPage).toBe(20)
  })

  it('list → meta.total falls back to data.length when no totalItems', async () => {
    mockFetch(() => ok({ items: [record, record] }))
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res.meta?.total).toBe(2)
  })

  it('response shape matches BackendResponse', async () => {
    mockFetch(() => ok({ items: [record] }))
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res).toHaveProperty('status')
    expect(res).toHaveProperty('data')
  })
})

// ── Neon ──────────────────────────────────────────────────────────────────────

describe('Neon adapter', () => {
  const adapter = createNeonAdapter({ connectionString: 'postgres://user:pass@host.neon.tech/db' })
  const rows = [{ id: '1', title: 'Hello' }]

  function neonOk(rows) {
    return ok({ rows })
  }

  it('list → SELECT built correctly', async () => {
    mockFetch(() => neonOk(rows))
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res.status).toBe(200)
    expect(res.data).toEqual(rows)
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(body.query).toMatch(/SELECT \* FROM posts/)
  })

  it('get → SELECT WHERE id=?', async () => {
    mockFetch(() => neonOk(rows))
    await adapter.query({ collection: 'posts', action: 'get', id: '1' })
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(body.query).toMatch(/WHERE id = \$1/)
    expect(body.params).toContain('1')
  })

  it('create → INSERT returns new record', async () => {
    mockFetch(() => neonOk(rows))
    const res = await adapter.query({ collection: 'posts', action: 'create', body: { title: 'x' } })
    expect(res.status).toBe(201)
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(body.query).toMatch(/INSERT INTO posts/)
  })

  it('update → UPDATE WHERE id=?', async () => {
    mockFetch(() => neonOk(rows))
    await adapter.query({ collection: 'posts', action: 'update', id: '1', body: { title: 'new' } })
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(body.query).toMatch(/UPDATE posts SET/)
    expect(body.query).toMatch(/WHERE id = \$/)
  })

  it('delete → DELETE WHERE id=?', async () => {
    mockFetch(() => neonOk([]))
    await adapter.query({ collection: 'posts', action: 'delete', id: '1' })
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(body.query).toMatch(/DELETE FROM posts WHERE id = \$1/)
  })

  it('network error → providerSignal: down', async () => {
    mockFetch(() => { throw new Error('network') })
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res.providerSignal).toBe('down')
  })

  it('healthCheck → SELECT 1 returns true', async () => {
    mockFetch(() => neonOk([]))
    expect(await adapter.healthCheck()).toBe(true)
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(body.query).toBe('SELECT 1')
  })

  it('response shape matches BackendResponse', async () => {
    mockFetch(() => neonOk(rows))
    const res = await adapter.query({ collection: 'posts', action: 'list' })
    expect(res).toHaveProperty('status')
    expect(res).toHaveProperty('data')
  })
})
