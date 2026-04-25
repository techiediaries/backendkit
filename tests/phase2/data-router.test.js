import { describe, it, expect } from 'vitest'
import { createSchemaRegistry } from '../../src/schema-registry.js'
import { createDataRouter } from '../../src/data-router.js'
import { makeFakeDataAdapter } from '../../adapters/data/fake.js'

// ── SchemaRegistry — primary ──────────────────────────────────────────────────

describe('SchemaRegistry — primary', () => {
  it('all collections resolve to default provider', async () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    const reg = createSchemaRegistry({ strategy: 'primary', defaultProviderId: 'a', collections: {} }, [a])
    const result = await reg.resolve('posts', 'list')
    expect(result[0].id).toBe('a')
  })

  it('unknown collection resolves to default', async () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    const reg = createSchemaRegistry({ strategy: 'primary', defaultProviderId: 'a', collections: {} }, [a])
    const result = await reg.resolve('anything', 'get')
    expect(result[0].id).toBe('a')
  })

  it('healthCheck false on default → still returns it (no health gate on primary)', async () => {
    const a = makeFakeDataAdapter({ id: 'a', healthy: false })
    const reg = createSchemaRegistry({ strategy: 'primary', defaultProviderId: 'a', collections: {} }, [a])
    const result = await reg.resolve('posts', 'list')
    expect(result[0].id).toBe('a')
  })
})

// ── SchemaRegistry — sharded ──────────────────────────────────────────────────

describe('SchemaRegistry — sharded', () => {
  it('mapped collection → correct provider', async () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    const b = makeFakeDataAdapter({ id: 'b' })
    const reg = createSchemaRegistry(
      { strategy: 'sharded', defaultProviderId: 'a', collections: { posts: 'b' } },
      [a, b]
    )
    const result = await reg.resolve('posts', 'list')
    expect(result[0].id).toBe('b')
  })

  it('unmapped collection → default provider', async () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    const b = makeFakeDataAdapter({ id: 'b' })
    const reg = createSchemaRegistry(
      { strategy: 'sharded', defaultProviderId: 'a', collections: { posts: 'b' } },
      [a, b]
    )
    const result = await reg.resolve('comments', 'list')
    expect(result[0].id).toBe('a')
  })

  it('multiple collections → correct providers each', async () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    const b = makeFakeDataAdapter({ id: 'b' })
    const c = makeFakeDataAdapter({ id: 'c' })
    const reg = createSchemaRegistry(
      { strategy: 'sharded', defaultProviderId: 'a', collections: { posts: 'b', files: 'c' } },
      [a, b, c]
    )
    expect((await reg.resolve('posts', 'list'))[0].id).toBe('b')
    expect((await reg.resolve('files', 'list'))[0].id).toBe('c')
    expect((await reg.resolve('other', 'list'))[0].id).toBe('a')
  })

  it('unknown provider id in schema → throws on init', () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    expect(() =>
      createSchemaRegistry(
        { strategy: 'sharded', defaultProviderId: 'a', collections: { posts: 'nonexistent' } },
        [a]
      )
    ).toThrow()
  })
})

// ── SchemaRegistry — replicated ───────────────────────────────────────────────

describe('SchemaRegistry — replicated', () => {
  it('resolve returns all providers for write', async () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    const b = makeFakeDataAdapter({ id: 'b' })
    const reg = createSchemaRegistry(
      { strategy: 'replicated', defaultProviderId: 'a', collections: {} },
      [a, b]
    )
    const result = await reg.resolve('posts', 'create')
    expect(result).toHaveLength(2)
  })

  it('write dispatches to all adapters', async () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    const b = makeFakeDataAdapter({ id: 'b' })
    const reg = createSchemaRegistry(
      { strategy: 'replicated', defaultProviderId: 'a', collections: {} },
      [a, b]
    )
    const result = await reg.resolve('posts', 'delete')
    expect(result.map(r => r.id)).toEqual(['a', 'b'])
  })

  it('read returns first healthy', async () => {
    const a = makeFakeDataAdapter({ id: 'a', healthy: false })
    const b = makeFakeDataAdapter({ id: 'b', healthy: true })
    const reg = createSchemaRegistry(
      { strategy: 'replicated', defaultProviderId: 'a', collections: {} },
      [a, b]
    )
    const result = await reg.resolve('posts', 'list')
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('b')
  })
})

// ── SchemaRegistry — read-fallback ────────────────────────────────────────────

describe('SchemaRegistry — read-fallback', () => {
  it('healthy primary → returns primary', async () => {
    const a = makeFakeDataAdapter({ id: 'a', healthy: true })
    const b = makeFakeDataAdapter({ id: 'b', healthy: true })
    const reg = createSchemaRegistry(
      { strategy: 'read-fallback', defaultProviderId: 'a', collections: {} },
      [a, b]
    )
    const result = await reg.resolve('posts', 'list')
    expect(result[0].id).toBe('a')
  })

  it('primary down → returns secondary', async () => {
    const a = makeFakeDataAdapter({ id: 'a', healthy: false })
    const b = makeFakeDataAdapter({ id: 'b', healthy: true })
    const reg = createSchemaRegistry(
      { strategy: 'read-fallback', defaultProviderId: 'a', collections: {} },
      [a, b]
    )
    const result = await reg.resolve('posts', 'list')
    expect(result[0].id).toBe('b')
  })

  it('all down → throws', async () => {
    const a = makeFakeDataAdapter({ id: 'a', healthy: false })
    const b = makeFakeDataAdapter({ id: 'b', healthy: false })
    const reg = createSchemaRegistry(
      { strategy: 'read-fallback', defaultProviderId: 'a', collections: {} },
      [a, b]
    )
    await expect(reg.resolve('posts', 'list')).rejects.toThrow()
  })
})

// ── DataRouter ────────────────────────────────────────────────────────────────

describe('DataRouter', () => {
  function makeRouter(adapters, config) {
    const reg = createSchemaRegistry(config, adapters)
    return createDataRouter(reg)
  }

  it('query dispatched to resolved adapter', async () => {
    const a = makeFakeDataAdapter({ id: 'a', responses: { 'posts.list': { status: 200, data: ['x'] } } })
    const router = makeRouter([a], { strategy: 'primary', defaultProviderId: 'a', collections: {} })
    const result = await router.query({ collection: 'posts', action: 'list' })
    expect(result.data).toEqual(['x'])
  })

  it('list action passes filters/sort/page', async () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    let received
    a.query = async (q) => { received = q; return { status: 200, data: [] } }
    const reg = createSchemaRegistry({ strategy: 'primary', defaultProviderId: 'a', collections: {} }, [a])
    const router = createDataRouter(reg)
    await router.query({ collection: 'posts', action: 'list', filters: { tag: 'js' }, sort: 'date', page: 2, perPage: 10 })
    expect(received.filters).toEqual({ tag: 'js' })
    expect(received.sort).toBe('date')
    expect(received.page).toBe(2)
    expect(received.perPage).toBe(10)
  })

  it('get action passes id', async () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    let received
    a.query = async (q) => { received = q; return { status: 200, data: {} } }
    const reg = createSchemaRegistry({ strategy: 'primary', defaultProviderId: 'a', collections: {} }, [a])
    const router = createDataRouter(reg)
    await router.query({ collection: 'posts', action: 'get', id: 'abc' })
    expect(received.id).toBe('abc')
  })

  it('create action passes body', async () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    let received
    a.query = async (q) => { received = q; return { status: 201, data: {} } }
    const reg = createSchemaRegistry({ strategy: 'primary', defaultProviderId: 'a', collections: {} }, [a])
    const router = createDataRouter(reg)
    await router.query({ collection: 'posts', action: 'create', body: { title: 'hi' } })
    expect(received.body).toEqual({ title: 'hi' })
  })

  it('update action passes id + body', async () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    let received
    a.query = async (q) => { received = q; return { status: 200, data: {} } }
    const reg = createSchemaRegistry({ strategy: 'primary', defaultProviderId: 'a', collections: {} }, [a])
    const router = createDataRouter(reg)
    await router.query({ collection: 'posts', action: 'update', id: '42', body: { title: 'new' } })
    expect(received.id).toBe('42')
    expect(received.body).toEqual({ title: 'new' })
  })

  it('delete action passes id', async () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    let received
    a.query = async (q) => { received = q; return { status: 200, data: null } }
    const reg = createSchemaRegistry({ strategy: 'primary', defaultProviderId: 'a', collections: {} }, [a])
    const router = createDataRouter(reg)
    await router.query({ collection: 'posts', action: 'delete', id: '99' })
    expect(received.id).toBe('99')
  })

  it('response returned as-is', async () => {
    const a = makeFakeDataAdapter({ id: 'a', responses: { 'posts.list': { status: 200, data: [{ id: '1', title: 'Test' }] } } })
    const router = makeRouter([a], { strategy: 'primary', defaultProviderId: 'a', collections: {} })
    const result = await router.query({ collection: 'posts', action: 'list' })
    expect(result).toEqual({ status: 200, data: [{ id: '1', title: 'Test' }] })
  })

  it('replicated write → dispatched to all adapters', async () => {
    const called = []
    const a = makeFakeDataAdapter({ id: 'a' })
    const b = makeFakeDataAdapter({ id: 'b' })
    a.query = async (q) => { called.push('a'); return { status: 201, data: { id: '1' } } }
    b.query = async (q) => { called.push('b'); return { status: 201, data: { id: '2' } } }
    const reg = createSchemaRegistry(
      { strategy: 'replicated', defaultProviderId: 'a', collections: {} },
      [a, b]
    )
    const router = createDataRouter(reg)
    await router.query({ collection: 'posts', action: 'create', body: { title: 'x' } })
    expect(called).toContain('a')
    expect(called).toContain('b')
  })

  it('replicated write → returns first success', async () => {
    const a = makeFakeDataAdapter({ id: 'a' })
    const b = makeFakeDataAdapter({ id: 'b' })
    a.query = async () => ({ status: 201, data: { id: 'from-a' } })
    b.query = async () => ({ status: 201, data: { id: 'from-b' } })
    const reg = createSchemaRegistry(
      { strategy: 'replicated', defaultProviderId: 'a', collections: {} },
      [a, b]
    )
    const router = createDataRouter(reg)
    const result = await router.query({ collection: 'posts', action: 'create', body: {} })
    expect(result.data.id).toBe('from-a')
  })

  it('replicated read → first healthy adapter used', async () => {
    const called = []
    const a = makeFakeDataAdapter({ id: 'a', healthy: false })
    const b = makeFakeDataAdapter({ id: 'b', healthy: true })
    a.query = async () => { called.push('a'); return { status: 200, data: [] } }
    b.query = async () => { called.push('b'); return { status: 200, data: ['result'] } }
    const reg = createSchemaRegistry(
      { strategy: 'replicated', defaultProviderId: 'a', collections: {} },
      [a, b]
    )
    const router = createDataRouter(reg)
    const result = await router.query({ collection: 'posts', action: 'list' })
    expect(called).toEqual(['b'])
    expect(result.data).toEqual(['result'])
  })

  it('sharded → different collections hit different adapters', async () => {
    const called = {}
    const a = makeFakeDataAdapter({ id: 'a' })
    const b = makeFakeDataAdapter({ id: 'b' })
    a.query = async () => { called.a = true; return { status: 200, data: [] } }
    b.query = async () => { called.b = true; return { status: 200, data: [] } }
    const reg = createSchemaRegistry(
      { strategy: 'sharded', defaultProviderId: 'a', collections: { files: 'b' } },
      [a, b]
    )
    const router = createDataRouter(reg)
    await router.query({ collection: 'posts', action: 'list' })
    await router.query({ collection: 'files', action: 'list' })
    expect(called.a).toBe(true)
    expect(called.b).toBe(true)
  })
})
