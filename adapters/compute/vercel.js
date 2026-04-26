/**
 * @param {{ projectUrl: string, token: string, priority?: number, enabled?: boolean }} opts
 * @returns {import('../../contracts/compute.js').ComputeAdapter}
 */
export function createVercelAdapter({ projectUrl, token, priority = 0, enabled = true }) {
  return {
    id: 'vercel',
    name: 'VercelAdapter',
    priority,
    enabled,

    async invoke(request) {
      try {
        const res = await fetch(`${projectUrl}${request.path}`, {
          method: request.method,
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
            ...request.headers
          },
          body: request.body !== undefined ? JSON.stringify(request.body) : undefined
        })
        if (res.status === 429) return { status: 429, data: null, providerSignal: 'rate_limited' }
        if (res.headers?.get?.('x-ratelimit-remaining') === '0') {
          return { status: res.status, data: null, providerSignal: 'rate_limited' }
        }
        if (!res.ok) return { status: res.status, data: null, providerSignal: 'down' }
        const data = await res.json()
        return { status: res.status, data }
      } catch {
        return { status: 503, data: null, providerSignal: 'down' }
      }
    },

    async healthCheck() {
      try {
        const res = await fetch(`${projectUrl}/api/_health`, {
          headers: { 'Authorization': `Bearer ${token}` }
        })
        return res.ok
      } catch {
        return false
      }
    }
  }
}
