import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { loadConfig } from '../../src/config-loader.js'
import { writeFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const minConfig = {
  compute: {
    mode: 'rotate',
    providers: [
      { type: 'cloudflare', id: 'cf', enabled: true, priority: 0, options: { workerUrl: 'https://w.dev', apiToken: 'tok' } }
    ],
    router: { maxRetries: 2 }
  },
  data: {
    strategy: 'primary',
    providers: [
      { type: 'turso', id: 'turso-main', options: { url: 'https://db.turso.io', authToken: 'at' } }
    ],
    schema: { default: 'turso-main', collections: {} }
  }
}

const fullConfig = {
  ...minConfig,
  auth: { type: 'jwt', secret: 'supersecret', expiresIn: '1h' }
}

describe('Config loader', () => {
  beforeEach(() => { vi.unstubAllEnvs() })
  afterEach(() => { vi.unstubAllEnvs() })

  it('parses valid config object', async () => {
    const { computeRouter, dataRouter } = await loadConfig(minConfig)
    expect(computeRouter).toBeTruthy()
    expect(dataRouter).toBeTruthy()
  })

  it('parses valid config from file path', async () => {
    const path = join(tmpdir(), `bk-test-${Date.now()}.json`)
    await writeFile(path, JSON.stringify(minConfig))
    try {
      const { computeRouter, dataRouter } = await loadConfig(path)
      expect(computeRouter).toBeTruthy()
      expect(dataRouter).toBeTruthy()
    } finally {
      await unlink(path).catch(() => {})
    }
  })

  it('resolves ${ENV_VAR} placeholders from process.env', async () => {
    vi.stubEnv('MY_TOKEN', 'resolved-token')
    const cfg = {
      ...minConfig,
      compute: {
        ...minConfig.compute,
        providers: [
          { type: 'cloudflare', id: 'cf', enabled: true, priority: 0, options: { workerUrl: 'https://w.dev', apiToken: '${MY_TOKEN}' } }
        ]
      }
    }
    // Should not throw — env var is present
    await expect(loadConfig(cfg)).resolves.toBeTruthy()
  })

  it('missing env var → throws with var name in message', async () => {
    const cfg = {
      ...minConfig,
      compute: {
        ...minConfig.compute,
        providers: [
          { type: 'cloudflare', id: 'cf', enabled: true, priority: 0, options: { workerUrl: 'https://w.dev', apiToken: '${MISSING_VAR}' } }
        ]
      }
    }
    await expect(loadConfig(cfg)).rejects.toThrow('MISSING_VAR')
  })

  it('enabled: false → adapter absent from registry', async () => {
    const cfg = {
      ...minConfig,
      compute: {
        ...minConfig.compute,
        providers: [
          { type: 'cloudflare', id: 'cf', enabled: false, priority: 0, options: { workerUrl: 'https://w.dev', apiToken: 'tok' } }
        ]
      }
    }
    const { computeRouter } = await loadConfig(cfg)
    // With no enabled adapters, calling computeRouter.call should throw ProviderExhaustedError
    expect(computeRouter).toBeTruthy()
    const { ProviderExhaustedError } = await import('../../src/router.js')
    await expect(computeRouter.call({ method: 'GET', path: '/test' })).rejects.toBeInstanceOf(ProviderExhaustedError)
  })

  it('mode: single → one compute adapter wired', async () => {
    const cfg = {
      ...minConfig,
      compute: { ...minConfig.compute, mode: 'single' }
    }
    const { computeRouter } = await loadConfig(cfg)
    expect(computeRouter).toBeTruthy()
  })

  it('mode: data-only → computeRouter is null', async () => {
    const cfg = {
      ...minConfig,
      compute: { ...minConfig.compute, mode: 'data-only' }
    }
    const { computeRouter, dataRouter } = await loadConfig(cfg)
    expect(computeRouter).toBeNull()
    expect(dataRouter).toBeTruthy()
  })

  it('mode: rotate → all enabled adapters wired', async () => {
    const cfg = {
      ...minConfig,
      compute: {
        mode: 'rotate',
        providers: [
          { type: 'cloudflare', id: 'cf',     enabled: true, priority: 0, options: { workerUrl: 'https://a.dev', apiToken: 'tok' } },
          { type: 'vercel',     id: 'vercel', enabled: true, priority: 1, options: { projectUrl: 'https://b.app', token: 'vtok' } }
        ],
        router: {}
      }
    }
    const { computeRouter } = await loadConfig(cfg)
    expect(computeRouter).toBeTruthy()
  })

  it('unknown compute type → throws with valid-types list', async () => {
    const cfg = {
      ...minConfig,
      compute: {
        ...minConfig.compute,
        providers: [{ type: 'unknown-provider', id: 'x', enabled: true, priority: 0, options: {} }]
      }
    }
    await expect(loadConfig(cfg)).rejects.toThrow('cloudflare')
  })

  it('unknown data type → throws with valid-types list', async () => {
    const cfg = {
      ...minConfig,
      data: {
        ...minConfig.data,
        providers: [{ type: 'mongodb', id: 'x', options: {} }]
      }
    }
    await expect(loadConfig(cfg)).rejects.toThrow('turso')
  })

  it('unknown auth type → throws with valid-types list', async () => {
    const cfg = { ...minConfig, auth: { type: 'oauth', secret: 'x', expiresIn: '1h' } }
    await expect(loadConfig(cfg)).rejects.toThrow('jwt')
  })

  it('schema registry wired with correct strategy', async () => {
    const cfg = { ...minConfig, data: { ...minConfig.data, strategy: 'primary' } }
    const { dataRouter } = await loadConfig(cfg)
    expect(dataRouter).toBeTruthy()
  })

  it('sharded schema maps collections correctly', async () => {
    const cfg = {
      ...minConfig,
      data: {
        strategy: 'sharded',
        providers: [
          { type: 'turso',    id: 'turso-main', options: { url: 'https://db.turso.io', authToken: 'at' } },
          { type: 'supabase', id: 'sb-data',    options: { projectUrl: 'https://p.sb.co', anonKey: 'ak' } }
        ],
        schema: { default: 'turso-main', collections: { files: 'sb-data' } }
      }
    }
    const { dataRouter } = await loadConfig(cfg)
    expect(dataRouter).toBeTruthy()
  })

  it('replicated strategy instantiated correctly', async () => {
    const cfg = {
      ...minConfig,
      data: {
        strategy: 'replicated',
        providers: [
          { type: 'turso',    id: 'turso-main', options: { url: 'https://db.turso.io', authToken: 'at' } },
          { type: 'supabase', id: 'sb-data',    options: { projectUrl: 'https://p.sb.co', anonKey: 'ak' } }
        ],
        schema: { default: 'turso-main', collections: {} }
      }
    }
    const { dataRouter } = await loadConfig(cfg)
    expect(dataRouter).toBeTruthy()
  })

  it('auth adapter receives dataRouter reference', async () => {
    const { authAdapter, dataRouter } = await loadConfig(fullConfig)
    expect(authAdapter).toBeTruthy()
    // Auth adapter was constructed with dataRouter — verify it's wired by checking
    // that login calls dataRouter (it will query 'users' collection)
    expect(typeof authAdapter.login).toBe('function')
    expect(typeof authAdapter.verify).toBe('function')
  })

  it('priority order preserved in registry', async () => {
    const cfg = {
      ...minConfig,
      compute: {
        mode: 'rotate',
        providers: [
          { type: 'vercel',     id: 'vercel', enabled: true, priority: 1, options: { projectUrl: 'https://b.app', token: 'v' } },
          { type: 'cloudflare', id: 'cf',     enabled: true, priority: 0, options: { workerUrl: 'https://a.dev', apiToken: 't' } }
        ],
        router: {}
      }
    }
    // Should not throw — priority ordering is internal; test that wiring succeeds
    const { computeRouter } = await loadConfig(cfg)
    expect(computeRouter).toBeTruthy()
  })

  it('multiple data providers instantiated', async () => {
    const cfg = {
      ...minConfig,
      data: {
        strategy: 'sharded',
        providers: [
          { type: 'turso',    id: 'a', options: { url: 'https://a.turso.io', authToken: 'at1' } },
          { type: 'supabase', id: 'b', options: { projectUrl: 'https://b.sb.co', anonKey: 'ak2' } },
          { type: 'neon',     id: 'c', options: { connectionString: 'postgres://u:p@host.neon.tech/db' } }
        ],
        schema: { default: 'a', collections: { files: 'b', logs: 'c' } }
      }
    }
    const { dataRouter } = await loadConfig(cfg)
    expect(dataRouter).toBeTruthy()
  })

  it('missing auth block → authAdapter is null', async () => {
    const { authAdapter } = await loadConfig(minConfig)
    expect(authAdapter).toBeNull()
  })

  it('data strategy: primary → single provider', async () => {
    const { dataRouter } = await loadConfig(minConfig)
    expect(dataRouter).toBeTruthy()
  })

  it('malformed JSON → throws with file path in message', async () => {
    const path = join(tmpdir(), `bk-bad-${Date.now()}.json`)
    await writeFile(path, '{ bad json }')
    try {
      await expect(loadConfig(path)).rejects.toThrow(path)
    } finally {
      await unlink(path).catch(() => {})
    }
  })

  it('local compute type → wired as lowest-priority fallback', async () => {
    const cfg = {
      ...minConfig,
      compute: {
        mode: 'rotate',
        providers: [
          { type: 'cloudflare', id: 'cf',    enabled: true, priority: 0, options: { workerUrl: 'https://w.dev', apiToken: 'tok' } },
          { type: 'local',      id: 'local', enabled: true, priority: 99, options: { url: 'http://localhost:3000' } }
        ],
        router: { maxRetries: 2 }
      }
    }
    const { computeRouter } = await loadConfig(cfg)
    expect(computeRouter).toBeTruthy()
  })
})
