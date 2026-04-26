/**
 * @param {{ workerUrl: string, apiToken: string, priority?: number, enabled?: boolean }} opts
 * @returns {import('../../contracts/compute.js').ComputeAdapter}
 */
export function createCloudflareAdapter({ workerUrl, apiToken, priority = 0, enabled = true }) {
  return {
    id: 'cloudflare',
    name: 'CloudflareAdapter',
    priority,
    enabled,

    async invoke(request) {
      try {
        const res = await fetch(`${workerUrl}${request.path}`, {
          method: request.method,
          headers: {
            'Authorization': `Bearer ${apiToken}`,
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
        const res = await fetch(`${workerUrl}/_health`, {
          headers: { 'Authorization': `Bearer ${apiToken}` }
        })
        return res.ok
      } catch {
        return false
      }
    }
  }
}
