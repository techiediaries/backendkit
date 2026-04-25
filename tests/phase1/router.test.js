import { describe, it, expect, beforeEach } from 'vitest'
import { createRegistry } from '../../src/registry.js'
import { createRotator } from '../../src/rotator.js'
import { createRouter, ProviderExhaustedError } from '../../src/router.js'
import { makeFakeComputeAdapter } from '../../adapters/compute/fake.js'

// ── Registry ──────────────────────────────────────────────────────────────────

describe('Registry', () => {
  let registry

  beforeEach(() => { registry = createRegistry() })

  it('add → list contains entry', () => {
    registry.add(makeFakeComputeAdapter({ id: 'a' }))
    expect(registry.list()).toHaveLength(1)
    expect(registry.list()[0].adapter.id).toBe('a')
  })

  it('disabled adapter → excluded from list', () => {
    registry.add(makeFakeComputeAdapter({ id: 'a', enabled: false }))
    expect(registry.list()).toHaveLength(0)
  })

  it('remove → gone from list', () => {
    registry.add(makeFakeComputeAdapter({ id: 'a' }))
    registry.remove('a')
    expect(registry.list()).toHaveLength(0)
  })

  it('setState rate_limited → persists', () => {
    registry.add(makeFakeComputeAdapter({ id: 'a' }))
    registry.setState('a', 'rate_limited')
    expect(registry.getState('a')).toBe('rate_limited')
  })

  it('list sorted by priority ascending', () => {
    registry.add(makeFakeComputeAdapter({ id: 'b', priority: 2 }))
    registry.add(makeFakeComputeAdapter({ id: 'a', priority: 0 }))
    registry.add(makeFakeComputeAdapter({ id: 'c', priority: 1 }))
    const ids = registry.list().map(e => e.adapter.id)
    expect(ids).toEqual(['a', 'c', 'b'])
  })

  it('list only returns enabled adapters', () => {
    registry.add(makeFakeComputeAdapter({ id: 'on', enabled: true }))
    registry.add(makeFakeComputeAdapter({ id: 'off', enabled: false }))
    expect(registry.list().map(e => e.adapter.id)).toEqual(['on'])
  })

  it('get unknown id → null', () => {
    expect(registry.get('nope')).toBeNull()
  })

  it('add duplicate id → throws', () => {
    registry.add(makeFakeComputeAdapter({ id: 'a' }))
    expect(() => registry.add(makeFakeComputeAdapter({ id: 'a' }))).toThrow()
  })
})

// ── Rotator ───────────────────────────────────────────────────────────────────

describe('Rotator', () => {
  let registry, rotator

  beforeEach(() => {
    registry = createRegistry()
    registry.add(makeFakeComputeAdapter({ id: 'a', priority: 0 }))
    registry.add(makeFakeComputeAdapter({ id: 'b', priority: 1 }))
    rotator = createRotator(registry)
  })

  it('markLimited → state rate_limited', () => {
    rotator.markLimited('a')
    expect(registry.getState('a')).toBe('rate_limited')
  })

  it('markDown → state down', () => {
    rotator.markDown('a')
    expect(registry.getState('a')).toBe('down')
  })

  it('markHealthy → state healthy', () => {
    rotator.markLimited('a')
    rotator.markHealthy('a')
    expect(registry.getState('a')).toBe('healthy')
  })

  it('nextHealthy skips rate_limited', () => {
    rotator.markLimited('a')
    expect(rotator.nextHealthy()?.adapter.id).toBe('b')
  })

  it('nextHealthy skips down', () => {
    rotator.markDown('a')
    expect(rotator.nextHealthy()?.adapter.id).toBe('b')
  })

  it('all unavailable → returns null', () => {
    rotator.markDown('a')
    rotator.markDown('b')
    expect(rotator.nextHealthy()).toBeNull()
  })
})

// ── Router — rotate mode ──────────────────────────────────────────────────────

describe('Router — rotate mode', () => {
  const req = { method: 'GET', path: '/api/test' }

  it('picks priority-0 adapter first', async () => {
    const registry = createRegistry()
    const calls = []
    const a = makeFakeComputeAdapter({ id: 'a', priority: 0, response: { data: 'from-a' } })
    const b = makeFakeComputeAdapter({ id: 'b', priority: 1, response: { data: 'from-b' } })
    const origA = a.invoke.bind(a)
    a.invoke = async (r) => { calls.push('a'); return origA(r) }
    registry.add(a)
    registry.add(b)
    const router = createRouter(registry)
    await router.call(req)
    expect(calls).toContain('a')
  })

  it('rotates on rate_limited signal', async () => {
    const registry = createRegistry()
    registry.add(makeFakeComputeAdapter({ id: 'a', priority: 0, failWith: 'rate_limited' }))
    registry.add(makeFakeComputeAdapter({ id: 'b', priority: 1, response: { data: 'ok' } }))
    const router = createRouter(registry, null, { maxRetries: 3 })
    const res = await router.call(req)
    expect(res.data).toBe('ok')
    expect(registry.getState('a')).toBe('rate_limited')
  })

  it('rotates on down signal', async () => {
    const registry = createRegistry()
    registry.add(makeFakeComputeAdapter({ id: 'a', priority: 0, failWith: 'down' }))
    registry.add(makeFakeComputeAdapter({ id: 'b', priority: 1, response: { data: 'ok' } }))
    const router = createRouter(registry, null, { maxRetries: 3 })
    const res = await router.call(req)
    expect(res.data).toBe('ok')
    expect(registry.getState('a')).toBe('down')
  })

  it('all limited → throws ProviderExhaustedError', async () => {
    const registry = createRegistry()
    registry.add(makeFakeComputeAdapter({ id: 'a', priority: 0, failWith: 'rate_limited' }))
    registry.add(makeFakeComputeAdapter({ id: 'b', priority: 1, failWith: 'rate_limited' }))
    const router = createRouter(registry, null, { maxRetries: 3 })
    await expect(router.call(req)).rejects.toBeInstanceOf(ProviderExhaustedError)
  })

  it('maxRetries respected', async () => {
    const registry = createRegistry()
    registry.add(makeFakeComputeAdapter({ id: 'a', priority: 0, failWith: 'rate_limited' }))
    registry.add(makeFakeComputeAdapter({ id: 'b', priority: 1, failWith: 'rate_limited' }))
    registry.add(makeFakeComputeAdapter({ id: 'c', priority: 2, response: { data: 'ok' } }))
    const router = createRouter(registry, null, { maxRetries: 1 })
    await expect(router.call(req)).rejects.toBeInstanceOf(ProviderExhaustedError)
  })

  it('request passed through unchanged', async () => {
    const registry = createRegistry()
    let received
    const a = makeFakeComputeAdapter({ id: 'a' })
    a.invoke = async (r) => { received = r; return { status: 200, data: null } }
    registry.add(a)
    const router = createRouter(registry)
    const myReq = { method: 'POST', path: '/api/save', body: { url: 'x' }, instanceId: 'abc' }
    await router.call(myReq)
    expect(received).toBe(myReq)
  })

  it('marks adapter rate_limited after signal', async () => {
    const registry = createRegistry()
    registry.add(makeFakeComputeAdapter({ id: 'a', priority: 0, failWith: 'rate_limited' }))
    registry.add(makeFakeComputeAdapter({ id: 'b', priority: 1 }))
    const router = createRouter(registry, null, { maxRetries: 3 })
    await router.call(req)
    expect(registry.getState('a')).toBe('rate_limited')
  })

  it('response returned as-is from adapter', async () => {
    const registry = createRegistry()
    registry.add(makeFakeComputeAdapter({ id: 'a', response: { status: 201, data: { id: '1' } } }))
    const router = createRouter(registry)
    const res = await router.call(req)
    expect(res.status).toBe(201)
    expect(res.data).toEqual({ id: '1' })
  })
})

// ── Router — single mode ──────────────────────────────────────────────────────

describe('Router — single mode', () => {
  const req = { method: 'GET', path: '/api/test' }

  it('uses first enabled adapter only', async () => {
    const registry = createRegistry()
    const calls = []
    const a = makeFakeComputeAdapter({ id: 'a', priority: 0 })
    const b = makeFakeComputeAdapter({ id: 'b', priority: 1 })
    a.invoke = async (r) => { calls.push('a'); return { status: 200, data: null } }
    b.invoke = async (r) => { calls.push('b'); return { status: 200, data: null } }
    registry.add(a)
    registry.add(b)
    const router = createRouter(registry, null, { mode: 'single' })
    await router.call(req)
    expect(calls).toEqual(['a'])
  })

  it('does not rotate on rate_limited', async () => {
    const registry = createRegistry()
    registry.add(makeFakeComputeAdapter({ id: 'a', priority: 0, failWith: 'rate_limited' }))
    registry.add(makeFakeComputeAdapter({ id: 'b', priority: 1 }))
    const router = createRouter(registry, null, { mode: 'single' })
    await expect(router.call(req)).rejects.toBeInstanceOf(ProviderExhaustedError)
  })

  it('throws immediately on failure, no fallback', async () => {
    const registry = createRegistry()
    registry.add(makeFakeComputeAdapter({ id: 'a', failWith: 'down' }))
    registry.add(makeFakeComputeAdapter({ id: 'b' }))
    const router = createRouter(registry, null, { mode: 'single' })
    await expect(router.call(req)).rejects.toBeInstanceOf(ProviderExhaustedError)
  })
})

// ── Router — data-only mode ───────────────────────────────────────────────────

describe('Router — data-only mode', () => {
  const req = { method: 'GET', path: '/api/test' }

  it('bypasses compute registry entirely', async () => {
    const registry = createRegistry()
    const computeCalls = []
    const a = makeFakeComputeAdapter({ id: 'a' })
    a.invoke = async () => { computeCalls.push('a'); return { status: 200, data: null } }
    registry.add(a)
    const dataRouter = { query: async () => ({ status: 200, data: [] }) }
    const router = createRouter(registry, dataRouter, { mode: 'data-only' })
    await router.call(req)
    expect(computeCalls).toHaveLength(0)
  })

  it('calls dataRouter.query directly', async () => {
    const registry = createRegistry()
    let queryCalled = false
    const dataRouter = { query: async (r) => { queryCalled = true; return { status: 200, data: [] } } }
    const router = createRouter(registry, dataRouter, { mode: 'data-only' })
    await router.call(req)
    expect(queryCalled).toBe(true)
  })

  it('returns dataRouter response', async () => {
    const registry = createRegistry()
    const dataRouter = { query: async () => ({ status: 200, data: [{ id: '1' }] }) }
    const router = createRouter(registry, dataRouter, { mode: 'data-only' })
    const res = await router.call(req)
    expect(res.data).toEqual([{ id: '1' }])
  })
})
