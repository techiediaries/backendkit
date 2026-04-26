/**
 * Local dev / fallback adapter. No auth, no path prefix.
 * Use as the lowest-priority provider so cloud adapters rotate to it
 * when unavailable, or enable it alone during local development.
 *
 * @param {{ url: string, priority?: number, enabled?: boolean }} opts
 * @returns {import('../../contracts/compute.js').ComputeAdapter}
 */
export function createLocalAdapter({ url, priority = 99, enabled = true }) {
  return {
    id: 'local',
    name: 'LocalAdapter',
    priority,
    enabled,

    async invoke(request) {
      try {
        const res = await fetch(`${url}${request.path}`, {
          method: request.method,
          headers: { 'Content-Type': 'application/json', ...request.headers },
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
        const res = await fetch(`${url}/_health`)
        return res.ok
      } catch {
        return false
      }
    }
  }
}
