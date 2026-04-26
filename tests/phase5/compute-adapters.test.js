import { describe, it, expect, vi, afterEach } from 'vitest'
import { createCloudflareAdapter } from '../../adapters/compute/cloudflare.js'
import { createVercelAdapter } from '../../adapters/compute/vercel.js'
import { createNetlifyAdapter } from '../../adapters/compute/netlify.js'
import { createSupabaseEdgeAdapter } from '../../adapters/compute/supabase-edge.js'
import { createPocketbaseComputeAdapter } from '../../adapters/compute/pocketbase.js'
import { createLocalAdapter } from '../../adapters/compute/local.js'

// ── fetch mock helpers ────────────────────────────────────────────────────────

function mockFetch(handler) {
  vi.stubGlobal('fetch', vi.fn(handler))
}

function ok(data = {}, status = 200, extraHeaders = {}) {
  const headers = { get: (k) => extraHeaders[k.toLowerCase()] ?? null }
  return Promise.resolve({ ok: true, status, headers, json: async () => data })
}

function fail(status) {
  const headers = { get: () => null }
  return Promise.resolve({ ok: false, status, headers, json: async () => ({}) })
}

afterEach(() => vi.unstubAllGlobals())

const req = { method: 'GET', path: '/api/test', headers: {}, body: undefined }
const postReq = { method: 'POST', path: '/api/save', headers: {}, body: { url: 'x' } }

// ── Cloudflare ────────────────────────────────────────────────────────────────

describe('Cloudflare adapter', () => {
  const adapter = createCloudflareAdapter({ workerUrl: 'https://my.workers.dev', apiToken: 'tok' })

  it('invoke sends request to workerUrl + path', async () => {
    mockFetch(() => ok({ result: 1 }))
    await adapter.invoke(req)
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('https://my.workers.dev/api/test')
  })

  it('invoke sets Authorization: Bearer header', async () => {
    mockFetch(() => ok())
    await adapter.invoke(req)
    expect(vi.mocked(fetch).mock.calls[0][1].headers['Authorization']).toBe('Bearer tok')
  })

  it('200 response → returned as BackendResponse', async () => {
    mockFetch(() => ok({ items: [] }))
    const res = await adapter.invoke(req)
    expect(res.status).toBe(200)
    expect(res.data).toEqual({ items: [] })
  })

  it('429 response → providerSignal: rate_limited', async () => {
    mockFetch(() => fail(429))
    const res = await adapter.invoke(req)
    expect(res.providerSignal).toBe('rate_limited')
  })

  it('network error → providerSignal: down', async () => {
    mockFetch(() => { throw new Error('network') })
    const res = await adapter.invoke(req)
    expect(res.providerSignal).toBe('down')
  })

  it('request body serialised correctly', async () => {
    mockFetch(() => ok())
    await adapter.invoke(postReq)
    const sent = JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)
    expect(sent).toEqual({ url: 'x' })
  })

  it('request method passed through', async () => {
    mockFetch(() => ok())
    await adapter.invoke({ ...req, method: 'DELETE' })
    expect(vi.mocked(fetch).mock.calls[0][1].method).toBe('DELETE')
  })

  it('request headers merged', async () => {
    mockFetch(() => ok())
    await adapter.invoke({ ...req, headers: { 'X-Custom': 'val' } })
    expect(vi.mocked(fetch).mock.calls[0][1].headers['X-Custom']).toBe('val')
  })

  it('healthCheck → GET /_health returns true', async () => {
    mockFetch(() => ok())
    expect(await adapter.healthCheck()).toBe(true)
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('https://my.workers.dev/_health')
  })

  it('healthCheck failure → returns false', async () => {
    mockFetch(() => { throw new Error('network') })
    expect(await adapter.healthCheck()).toBe(false)
  })
})

// ── Vercel ────────────────────────────────────────────────────────────────────

describe('Vercel adapter', () => {
  const adapter = createVercelAdapter({ projectUrl: 'https://my.vercel.app', token: 'vtok' })

  it('invoke sends request to projectUrl + path', async () => {
    mockFetch(() => ok())
    await adapter.invoke(req)
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('https://my.vercel.app/api/test')
  })

  it('invoke sets Authorization: Bearer header', async () => {
    mockFetch(() => ok())
    await adapter.invoke(req)
    expect(vi.mocked(fetch).mock.calls[0][1].headers['Authorization']).toBe('Bearer vtok')
  })

  it('200 response → returned as BackendResponse', async () => {
    mockFetch(() => ok({ data: 'ok' }))
    const res = await adapter.invoke(req)
    expect(res.status).toBe(200)
    expect(res.data).toEqual({ data: 'ok' })
  })

  it('429 response → providerSignal: rate_limited', async () => {
    mockFetch(() => fail(429))
    const res = await adapter.invoke(req)
    expect(res.providerSignal).toBe('rate_limited')
  })

  it('X-RateLimit-Remaining: 0 → providerSignal: rate_limited', async () => {
    mockFetch(() => ok({}, 200, { 'x-ratelimit-remaining': '0' }))
    const res = await adapter.invoke(req)
    expect(res.providerSignal).toBe('rate_limited')
  })

  it('network error → providerSignal: down', async () => {
    mockFetch(() => { throw new Error('network') })
    const res = await adapter.invoke(req)
    expect(res.providerSignal).toBe('down')
  })

  it('request body serialised correctly', async () => {
    mockFetch(() => ok())
    await adapter.invoke(postReq)
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)).toEqual({ url: 'x' })
  })

  it('request headers merged', async () => {
    mockFetch(() => ok())
    await adapter.invoke({ ...req, headers: { 'X-Bk-Instance': 'uuid' } })
    expect(vi.mocked(fetch).mock.calls[0][1].headers['X-Bk-Instance']).toBe('uuid')
  })

  it('healthCheck → GET /api/_health returns true', async () => {
    mockFetch(() => ok())
    expect(await adapter.healthCheck()).toBe(true)
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('https://my.vercel.app/api/_health')
  })

  it('healthCheck failure → returns false', async () => {
    mockFetch(() => { throw new Error('network') })
    expect(await adapter.healthCheck()).toBe(false)
  })
})

// ── Netlify ───────────────────────────────────────────────────────────────────

describe('Netlify adapter', () => {
  const adapter = createNetlifyAdapter({ siteUrl: 'https://my.netlify.app', token: 'ntok' })

  it('invoke prefixes path with /.netlify/functions/', async () => {
    mockFetch(() => ok())
    await adapter.invoke(req)
    const url = vi.mocked(fetch).mock.calls[0][0]
    expect(url).toContain('/.netlify/functions/api/test')
  })

  it('invoke sets Authorization: Bearer header', async () => {
    mockFetch(() => ok())
    await adapter.invoke(req)
    expect(vi.mocked(fetch).mock.calls[0][1].headers['Authorization']).toBe('Bearer ntok')
  })

  it('200 response returned correctly', async () => {
    mockFetch(() => ok({ result: 'ok' }))
    const res = await adapter.invoke(req)
    expect(res.status).toBe(200)
    expect(res.data).toEqual({ result: 'ok' })
  })

  it('429 → providerSignal: rate_limited', async () => {
    mockFetch(() => fail(429))
    expect((await adapter.invoke(req)).providerSignal).toBe('rate_limited')
  })

  it('network error → providerSignal: down', async () => {
    mockFetch(() => { throw new Error('network') })
    expect((await adapter.invoke(req)).providerSignal).toBe('down')
  })

  it('request body passed through', async () => {
    mockFetch(() => ok())
    await adapter.invoke(postReq)
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)).toEqual({ url: 'x' })
  })

  it('healthCheck returns true', async () => {
    mockFetch(() => ok())
    expect(await adapter.healthCheck()).toBe(true)
  })

  it('healthCheck failure → returns false', async () => {
    mockFetch(() => { throw new Error('network') })
    expect(await adapter.healthCheck()).toBe(false)
  })
})

// ── Supabase Edge ─────────────────────────────────────────────────────────────

describe('Supabase Edge adapter', () => {
  const adapter = createSupabaseEdgeAdapter({ projectUrl: 'https://proj.supabase.co', anonKey: 'anon' })

  it('invoke prefixes path with /functions/v1/', async () => {
    mockFetch(() => ok())
    await adapter.invoke(req)
    const url = vi.mocked(fetch).mock.calls[0][0]
    expect(url).toContain('/functions/v1/api/test')
  })

  it('invoke sets Authorization: Bearer anonKey', async () => {
    mockFetch(() => ok())
    await adapter.invoke(req)
    expect(vi.mocked(fetch).mock.calls[0][1].headers['Authorization']).toBe('Bearer anon')
  })

  it('200 response returned correctly', async () => {
    mockFetch(() => ok({ ok: true }))
    const res = await adapter.invoke(req)
    expect(res.status).toBe(200)
  })

  it('429 → providerSignal: rate_limited', async () => {
    mockFetch(() => fail(429))
    expect((await adapter.invoke(req)).providerSignal).toBe('rate_limited')
  })

  it('network error → providerSignal: down', async () => {
    mockFetch(() => { throw new Error('network') })
    expect((await adapter.invoke(req)).providerSignal).toBe('down')
  })

  it('request body passed through', async () => {
    mockFetch(() => ok())
    await adapter.invoke(postReq)
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)).toEqual({ url: 'x' })
  })

  it('healthCheck returns true', async () => {
    mockFetch(() => ok())
    expect(await adapter.healthCheck()).toBe(true)
  })

  it('healthCheck failure → returns false', async () => {
    mockFetch(() => { throw new Error('network') })
    expect(await adapter.healthCheck()).toBe(false)
  })
})

// ── PocketBase Compute ────────────────────────────────────────────────────────

describe('PocketBase compute adapter', () => {
  const adapter = createPocketbaseComputeAdapter({ url: 'https://pb.example.com' })

  it('invoke sends request to url + /api/ + path', async () => {
    mockFetch(() => ok())
    await adapter.invoke(req)
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('https://pb.example.com/api/api/test')
  })

  it('200 response returned correctly', async () => {
    mockFetch(() => ok({ items: [1] }))
    const res = await adapter.invoke(req)
    expect(res.status).toBe(200)
    expect(res.data).toEqual({ items: [1] })
  })

  it('429 → providerSignal: rate_limited', async () => {
    mockFetch(() => fail(429))
    expect((await adapter.invoke(req)).providerSignal).toBe('rate_limited')
  })

  it('network error → providerSignal: down', async () => {
    mockFetch(() => { throw new Error('network') })
    expect((await adapter.invoke(req)).providerSignal).toBe('down')
  })

  it('request body passed through', async () => {
    mockFetch(() => ok())
    await adapter.invoke(postReq)
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)).toEqual({ url: 'x' })
  })

  it('request method passed through', async () => {
    mockFetch(() => ok())
    await adapter.invoke({ ...req, method: 'POST' })
    expect(vi.mocked(fetch).mock.calls[0][1].method).toBe('POST')
  })

  it('healthCheck returns true', async () => {
    mockFetch(() => ok({ code: 200 }))
    expect(await adapter.healthCheck()).toBe(true)
  })

  it('healthCheck failure → returns false', async () => {
    mockFetch(() => { throw new Error('network') })
    expect(await adapter.healthCheck()).toBe(false)
  })
})

// ── Local ─────────────────────────────────────────────────────────────────────

describe('Local adapter', () => {
  const adapter = createLocalAdapter({ url: 'http://localhost:3000' })

  it('invoke sends request to url + path directly (no prefix)', async () => {
    mockFetch(() => ok())
    await adapter.invoke(req)
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('http://localhost:3000/api/test')
  })

  it('no Authorization header added', async () => {
    mockFetch(() => ok())
    await adapter.invoke(req)
    const headers = vi.mocked(fetch).mock.calls[0][1].headers
    expect(headers['Authorization']).toBeUndefined()
  })

  it('200 response returned correctly', async () => {
    mockFetch(() => ok({ result: 'ok' }))
    const res = await adapter.invoke(req)
    expect(res.status).toBe(200)
    expect(res.data).toEqual({ result: 'ok' })
  })

  it('429 → providerSignal: rate_limited', async () => {
    mockFetch(() => fail(429))
    expect((await adapter.invoke(req)).providerSignal).toBe('rate_limited')
  })

  it('network error → providerSignal: down', async () => {
    mockFetch(() => { throw new Error('ECONNREFUSED') })
    expect((await adapter.invoke(req)).providerSignal).toBe('down')
  })

  it('request body passed through', async () => {
    mockFetch(() => ok())
    await adapter.invoke(postReq)
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1].body)).toEqual({ url: 'x' })
  })

  it('healthCheck → GET /_health returns true', async () => {
    mockFetch(() => ok())
    expect(await adapter.healthCheck()).toBe(true)
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('http://localhost:3000/_health')
  })

  it('healthCheck failure → returns false (server not running)', async () => {
    mockFetch(() => { throw new Error('ECONNREFUSED') })
    expect(await adapter.healthCheck()).toBe(false)
  })
})
