/**
 * @param {{ projectUrl: string, anonKey: string, priority?: number, enabled?: boolean }} opts
 * @returns {import('../../contracts/compute.js').ComputeAdapter}
 */
export function createSupabaseEdgeAdapter({ projectUrl, anonKey, priority = 0, enabled = true }) {
  return {
    id: 'supabase-edge',
    name: 'SupabaseEdgeAdapter',
    priority,
    enabled,

    async invoke(request) {
      const path = `/functions/v1${request.path}`
      try {
        const res = await fetch(`${projectUrl}${path}`, {
          method: request.method,
          headers: {
            'Authorization': `Bearer ${anonKey}`,
            'Content-Type': 'application/json',
            ...request.headers
          },
          body: request.body !== undefined ? JSON.stringify(request.body) : undefined
        })
        if (res.status === 429) return { status: 429, data: null, providerSignal: 'rate_limited' }
        if (!res.ok) return { status: res.status, data: null, providerSignal: 'down' }
        const data = await res.json()
        return { status: res.status, data }
      } catch {
        return { status: 503, data: null, providerSignal: 'down' }
      }
    },

    async healthCheck() {
      try {
        const res = await fetch(`${projectUrl}/functions/v1/_health`, {
          headers: { 'Authorization': `Bearer ${anonKey}` }
        })
        return res.ok
      } catch {
        return false
      }
    }
  }
}
