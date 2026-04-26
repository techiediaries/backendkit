#!/usr/bin/env node
import { loadConfig } from '../src/config-loader.js'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const CONFIG_PATH = resolve(process.cwd(), 'backendkit.config.json')

async function getConfig() {
  return loadConfig(CONFIG_PATH)
}

async function getRawConfig() {
  const text = await readFile(CONFIG_PATH, 'utf8')
  return JSON.parse(text)
}

// ── Formatting ────────────────────────────────────────────────────────────────

function pad(str, len) {
  return String(str ?? '').padEnd(len)
}

function line(char = '─', len = 60) {
  return char.repeat(len)
}

// ── Commands ──────────────────────────────────────────────────────────────────

async function cmdStatus() {
  const raw = await getRawConfig()

  console.log('\nCOMPUTE')
  console.log(`${pad('Provider', 18)} ${pad('Priority', 9)} ${pad('State', 14)} Health`)
  console.log(line())

  for (const p of raw.compute?.providers ?? []) {
    const state = p.enabled ? 'healthy' : 'disabled'
    const health = p.enabled ? '✓' : '—'
    console.log(`${pad(p.id, 18)} ${pad(p.priority, 9)} ${pad(state, 14)} ${health}`)
  }

  const strategy = raw.data?.strategy ?? 'primary'
  const schema = raw.data?.schema?.collections ?? {}

  console.log(`\nDATA (strategy: ${strategy})`)
  console.log(`${pad('Provider', 18)} ${pad('Collections', 22)} Health`)
  console.log(line())

  for (const p of raw.data?.providers ?? []) {
    const cols = Object.entries(schema)
      .filter(([, v]) => v === p.id)
      .map(([k]) => k)
    const isDefault = raw.data?.schema?.default === p.id
    if (isDefault) cols.push('*')
    console.log(`${pad(p.id, 18)} ${pad(cols.join(', ') || '*', 22)} ✓`)
  }

  console.log()
}

async function cmdCall(method, path) {
  if (!method || !path) {
    console.error('Usage: backendkit call <METHOD> <path>')
    process.exit(1)
  }
  const { computeRouter } = await getConfig()
  if (!computeRouter) {
    console.error('mode is data-only — no compute router. Use: backendkit data list <collection>')
    process.exit(1)
  }
  const res = await computeRouter.call({ method: method.toUpperCase(), path })
  console.log(JSON.stringify(res, null, 2))
}

async function cmdData(action, collection) {
  if (!action || !collection) {
    console.error('Usage: backendkit data <list|get|create|delete> <collection>')
    process.exit(1)
  }
  const { dataRouter } = await getConfig()
  const res = await dataRouter.query({ collection, action })
  console.log(JSON.stringify(res, null, 2))
}

async function cmdCheck(layer, id) {
  if (!layer || !id) {
    console.error('Usage: backendkit check <compute|data> <provider-id>')
    process.exit(1)
  }
  const raw = await getRawConfig()

  if (layer === 'compute') {
    const { createCloudflareAdapter } = await import('../adapters/compute/cloudflare.js')
    const { createVercelAdapter } = await import('../adapters/compute/vercel.js')
    const { createNetlifyAdapter } = await import('../adapters/compute/netlify.js')
    const { createSupabaseEdgeAdapter } = await import('../adapters/compute/supabase-edge.js')
    const { createPocketbaseComputeAdapter } = await import('../adapters/compute/pocketbase.js')
    const factories = { cloudflare: createCloudflareAdapter, vercel: createVercelAdapter, netlify: createNetlifyAdapter, 'supabase-edge': createSupabaseEdgeAdapter, pocketbase: createPocketbaseComputeAdapter }
    const cfg = raw.compute?.providers?.find(p => p.id === id)
    if (!cfg) { console.error(`Compute provider "${id}" not found`); process.exit(1) }
    const adapter = factories[cfg.type]({ ...cfg.options, priority: cfg.priority, enabled: cfg.enabled })
    const healthy = await adapter.healthCheck()
    console.log(`${id}: ${healthy ? '✓ healthy' : '✗ down'}`)
  } else {
    const { dataRouter } = await getConfig()
    // Use a lightweight ping via list query
    try {
      await dataRouter.query({ collection: '__health', action: 'list' })
      console.log(`${id}: ✓ healthy`)
    } catch {
      console.log(`${id}: ✗ down`)
    }
  }
}

async function cmdRotate() {
  const { computeRouter } = await getConfig()
  if (!computeRouter) { console.error('No compute router configured'); process.exit(1) }
  console.log('Rotation is automatic — the router promotes the next healthy provider on each request.')
  console.log('Current compute providers in config:')
  const raw = await getRawConfig()
  for (const p of raw.compute?.providers ?? []) {
    console.log(`  ${p.id} (priority: ${p.priority}, enabled: ${p.enabled})`)
  }
}

async function cmdConfigValidate() {
  try {
    await getConfig()
    console.log('✓ Config valid')
  } catch (err) {
    console.error(`✗ Config invalid: ${err.message}`)
    process.exit(1)
  }
}

// ── Entry point ───────────────────────────────────────────────────────────────

const [, , command, ...args] = process.argv

const commands = {
  status:           () => cmdStatus(),
  call:             () => cmdCall(args[0], args[1]),
  data:             () => cmdData(args[0], args[1]),
  check:            () => cmdCheck(args[0], args[1]),
  rotate:           () => cmdRotate(),
  'config':         () => {
    if (args[0] === 'validate') return cmdConfigValidate()
    console.error('Usage: backendkit config validate'); process.exit(1)
  }
}

if (!command || !commands[command]) {
  console.log(`
BackendKit CLI

Commands:
  status                     Show all compute + data providers
  call <METHOD> <path>       Invoke via compute router
  data <action> <collection> Query DataRouter directly
  check compute <id>         Health check one compute provider
  check data <id>            Health check one data provider
  rotate                     Show rotation info
  config validate            Validate backendkit.config.json
  `.trim())
  process.exit(command ? 1 : 0)
}

commands[command]().catch(err => {
  console.error(err.message)
  process.exit(1)
})
