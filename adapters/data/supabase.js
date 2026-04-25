/**
 * @param {{ projectUrl: string, anonKey: string, serviceKey?: string }} opts
 * @returns {import('../../contracts/data.js').DataAdapter}
 */
export function createSupabaseDataAdapter({ projectUrl, anonKey, serviceKey }) {
  const base = `${projectUrl}/rest/v1`
  const headers = {
    'apikey': anonKey,
    'Authorization': `Bearer ${serviceKey ?? anonKey}`,
    'Content-Type': 'application/json',
    'Prefer': 'return=representation'
  }

  function buildQuery(filters = {}) {
    const params = Object.entries(filters).map(([k, v]) => `${k}=eq.${encodeURIComponent(v)}`)
    return params.length ? '?' + params.join('&') : ''
  }

  async function request(method, path, body) {
    try {
      const res = await fetch(path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
      })
      if (res.status === 429) return { signal: 'rate_limited', status: 429 }
      if (!res.ok) return { signal: 'down', status: res.status }
      const data = res.status === 204 ? null : await res.json()
      return { data, status: res.status }
    } catch {
      return { signal: 'down', status: 503 }
    }
  }

  return {
    id: projectUrl,
    name: 'SupabaseDataAdapter',

    async query({ collection, action, id, body, filters, sort, page = 1, perPage = 20 }) {
      // files collection → Supabase Storage
      if (collection === 'files') {
        const storagePath = `${projectUrl}/storage/v1/object/${id ?? ''}`
        if (action === 'get') {
          const result = await request('GET', storagePath)
          if (result.signal) return { status: result.status, data: null, providerSignal: result.signal }
          return { status: 200, data: result.data }
        }
      }

      if (action === 'list') {
        const qs = buildQuery(filters)
        const order = sort ? `&order=${sort}` : ''
        const range = `&limit=${perPage}&offset=${(page - 1) * perPage}`
        const result = await request('GET', `${base}/${collection}${qs || '?'}${qs ? '' : ''}${order}${range}`)
        if (result.signal) return { status: result.status, data: null, providerSignal: result.signal }
        return { status: 200, data: result.data }
      }
      if (action === 'get') {
        const result = await request('GET', `${base}/${collection}?id=eq.${id}`)
        if (result.signal) return { status: result.status, data: null, providerSignal: result.signal }
        const rows = Array.isArray(result.data) ? result.data : []
        return { status: 200, data: rows[0] ?? null }
      }
      if (action === 'create') {
        const result = await request('POST', `${base}/${collection}`, body)
        if (result.signal) return { status: result.status, data: null, providerSignal: result.signal }
        const created = Array.isArray(result.data) ? result.data[0] : result.data
        return { status: 201, data: created }
      }
      if (action === 'update') {
        const result = await request('PATCH', `${base}/${collection}?id=eq.${id}`, body)
        if (result.signal) return { status: result.status, data: null, providerSignal: result.signal }
        const updated = Array.isArray(result.data) ? result.data[0] : result.data
        return { status: 200, data: updated }
      }
      if (action === 'delete') {
        const result = await request('DELETE', `${base}/${collection}?id=eq.${id}`)
        if (result.signal) return { status: result.status, data: null, providerSignal: result.signal }
        return { status: 200, data: null }
      }
      return { status: 400, data: null, error: `Unknown action: ${action}` }
    },

    async healthCheck() {
      try {
        const res = await fetch(`${base}/`, { headers })
        return res.ok
      } catch {
        return false
      }
    }
  }
}
