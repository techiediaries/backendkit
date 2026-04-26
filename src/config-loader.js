import { createRegistry } from './registry.js'
import { createRouter } from './router.js'
import { createSchemaRegistry } from './schema-registry.js'
import { createDataRouter } from './data-router.js'
import { createCloudflareAdapter } from '../adapters/compute/cloudflare.js'
import { createVercelAdapter } from '../adapters/compute/vercel.js'
import { createNetlifyAdapter } from '../adapters/compute/netlify.js'
import { createSupabaseEdgeAdapter } from '../adapters/compute/supabase-edge.js'
import { createPocketbaseComputeAdapter } from '../adapters/compute/pocketbase.js'
import { createLocalAdapter } from '../adapters/compute/local.js'
import { createTursoAdapter } from '../adapters/data/turso.js'
import { createSupabaseDataAdapter } from '../adapters/data/supabase.js'
import { createPocketbaseDataAdapter } from '../adapters/data/pocketbase.js'
import { createNeonAdapter } from '../adapters/data/neon.js'
import { createJwtAuthAdapter } from '../auth/jwt-adapter.js'

const COMPUTE_TYPES = ['cloudflare', 'vercel', 'netlify', 'supabase-edge', 'pocketbase', 'local']
const DATA_TYPES = ['turso', 'supabase', 'pocketbase', 'neon']
const AUTH_TYPES = ['jwt']

function resolveEnv(value) {
  if (typeof value !== 'string') return value
  return value.replace(/\$\{([^}]+)\}/g, (_, name) => {
    if (!(name in process.env)) throw new Error(`Missing environment variable: ${name}`)
    return process.env[name]
  })
}

function resolveAll(obj) {
  if (typeof obj === 'string') return resolveEnv(obj)
  if (Array.isArray(obj)) return obj.map(resolveAll)
  if (obj && typeof obj === 'object') {
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, resolveAll(v)]))
  }
  return obj
}

function buildComputeAdapter(cfg) {
  const o = cfg.options ?? {}
  switch (cfg.type) {
    case 'cloudflare':    return createCloudflareAdapter({ workerUrl: o.workerUrl, apiToken: o.apiToken, priority: cfg.priority, enabled: cfg.enabled })
    case 'vercel':        return createVercelAdapter({ projectUrl: o.projectUrl, token: o.token, priority: cfg.priority, enabled: cfg.enabled })
    case 'netlify':       return createNetlifyAdapter({ siteUrl: o.siteUrl, token: o.token, priority: cfg.priority, enabled: cfg.enabled })
    case 'supabase-edge': return createSupabaseEdgeAdapter({ projectUrl: o.projectUrl, anonKey: o.anonKey, priority: cfg.priority, enabled: cfg.enabled })
    case 'pocketbase':    return createPocketbaseComputeAdapter({ url: o.url, priority: cfg.priority, enabled: cfg.enabled })
    case 'local':         return createLocalAdapter({ url: o.url, priority: cfg.priority, enabled: cfg.enabled })
    default: throw new Error(`Unknown compute type "${cfg.type}". Valid types: ${COMPUTE_TYPES.join(', ')}`)
  }
}

function buildDataAdapter(cfg) {
  const o = cfg.options ?? {}
  switch (cfg.type) {
    case 'turso':       return createTursoAdapter({ url: o.url, authToken: o.authToken })
    case 'supabase':    return createSupabaseDataAdapter({ projectUrl: o.projectUrl, anonKey: o.anonKey, serviceKey: o.serviceKey })
    case 'pocketbase':  return createPocketbaseDataAdapter({ url: o.url, email: o.email, password: o.password })
    case 'neon':        return createNeonAdapter({ connectionString: o.connectionString })
    default: throw new Error(`Unknown data type "${cfg.type}". Valid types: ${DATA_TYPES.join(', ')}`)
  }
}

/**
 * @param {string | import('../contracts/config.js').BackendKitConfig} pathOrObject
 * @returns {Promise<{ computeRouter: ReturnType<import('./router.js').createRouter>|null, dataRouter: ReturnType<import('./data-router.js').createDataRouter>, authAdapter: ReturnType<import('../auth/jwt-adapter.js').createJwtAuthAdapter>|null }>}
 */
export async function loadConfig(pathOrObject) {
  let raw
  if (typeof pathOrObject === 'string') {
    try {
      const { readFile } = await import('node:fs/promises')
      const text = await readFile(pathOrObject, 'utf8')
      raw = JSON.parse(text)
    } catch (err) {
      throw new Error(`Failed to load config from "${pathOrObject}": ${err.message}`)
    }
  } else {
    raw = pathOrObject
  }

  const config = resolveAll(raw)

  // ── Data layer ──────────────────────────────────────────────────────────────
  const dataAdapters = config.data.providers.map(buildDataAdapter)
  const schemaConfig = {
    strategy: config.data.strategy,
    defaultProviderId: dataAdapters.find(a => a.id === config.data.schema?.default)?.id
      ?? dataAdapters[0]?.id,
    collections: config.data.schema?.collections ?? {}
  }

  // Map provider id from config to adapter id (adapter.id is the url/connectionString)
  // We need a stable id mapping — wrap each adapter with its config id
  const namedAdapters = config.data.providers.map((cfg, i) => ({
    ...dataAdapters[i],
    id: cfg.id
  }))

  const schemaRegistry = createSchemaRegistry(
    { ...schemaConfig, defaultProviderId: config.data.schema?.default ?? config.data.providers[0]?.id },
    namedAdapters
  )
  const dataRouter = createDataRouter(schemaRegistry)

  // ── Compute layer ───────────────────────────────────────────────────────────
  let computeRouter = null
  if (config.compute.mode !== 'data-only') {
    const registry = createRegistry()
    for (const cfg of config.compute.providers) {
      if (!cfg.enabled) continue
      const adapter = buildComputeAdapter(cfg)
      // Give adapter its config id
      adapter.id = cfg.id
      registry.add(adapter)
    }
    computeRouter = createRouter(registry, dataRouter, config.compute.router ?? {})
  }

  // ── Auth ────────────────────────────────────────────────────────────────────
  let authAdapter = null
  if (config.auth) {
    if (!AUTH_TYPES.includes(config.auth.type)) {
      throw new Error(`Unknown auth type "${config.auth.type}". Valid types: ${AUTH_TYPES.join(', ')}`)
    }
    authAdapter = createJwtAuthAdapter({
      secret: config.auth.secret,
      expiresIn: config.auth.expiresIn ?? '7d',
      dataRouter
    })
  }

  return { computeRouter, dataRouter, authAdapter }
}
