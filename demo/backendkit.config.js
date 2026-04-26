/**
 * Dynamic BackendKit config for the bookmarks demo.
 *
 * - SUPABASE_URL not set → PocketBase only (local dev, zero cloud accounts needed)
 * - SUPABASE_URL set     → Supabase primary + PocketBase as read-fallback
 *
 * Switch is fully transparent to bookmarks.js — same dataRouter.query() calls
 * work against either provider.
 */

export function buildConfig() {
  const pbOpts = {
    url: process.env.POCKETBASE_URL ?? 'http://localhost:8090',
    email: process.env.POCKETBASE_EMAIL ?? 'admin@local.dev',
    password: process.env.POCKETBASE_PASSWORD ?? 'adminpassword'
  }

  const supabaseConfigured = Boolean(process.env.SUPABASE_URL)

  const providers = []

  if (supabaseConfigured) {
    providers.push({
      type: 'supabase',
      id: 'sb',
      options: {
        projectUrl: process.env.SUPABASE_URL,
        anonKey: process.env.SUPABASE_ANON_KEY,
        serviceKey: process.env.SUPABASE_SERVICE_KEY
      }
    })
  }

  providers.push({ type: 'pocketbase', id: 'pb-local', options: pbOpts })

  return {
    compute: { mode: 'data-only' },
    data: {
      strategy: supabaseConfigured ? 'read-fallback' : 'primary',
      providers,
      schema: {
        default: supabaseConfigured ? 'sb' : 'pb-local',
        collections: {}
      }
    }
  }
}
