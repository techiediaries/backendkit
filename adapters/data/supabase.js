/**
 * @param {{ projectUrl: string, anonKey: string, serviceKey?: string }} opts
 * @returns {import('../../contracts/data.js').DataAdapter}
 */
export function createSupabaseDataAdapter({ projectUrl, anonKey, serviceKey }) {
  const base = `${projectUrl}/rest/v1`
  const baseHeaders = {
    'apikey': anonKey,
    'Authorization': `Bearer ${serviceKey ?? anonKey}`,
    'Content-Type': 'application/json',
    'Prefer': 'return=representation'
  }

  async function request(method, path, body, extraHeaders = {}) {
    try {
      const res = await fetch(path, {
        method,
        headers: { ...baseHeaders, ...extraHeaders },
        body: body !== undefined ? JSON.stringify(body) : undefined
      })
      if (res.status === 429) return { signal: 'rate_limited', status: 429, headers: res.headers }
      if (!res.ok) return { signal: 'down', status: res.status, headers: res.headers }
      const data = res.status === 204 ? null : await res.json()
      return { data, status: res.status, headers: res.headers }
    } catch {
      return { signal: 'down', status: 503, headers: null }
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
        const parts = []
        if (filters) Object.entries(filters).forEach(([k, v]) => parts.push(`${k}=eq.${encodeURIComponent(v)}`))
        if (sort) parts.push(`order=${sort}`)
        parts.push(`limit=${perPage}`)
        parts.push(`offset=${(page - 1) * perPage}`)
        const queryString = '?' + parts.join('&')
        const result = await request('GET', `${base}/${collection}${queryString}`, undefined, { 'Prefer': 'return=representation,count=exact' })
        if (result.signal) return { status: result.status, data: null, providerSignal: result.signal }
        const contentRange = result.headers?.get('content-range')
        const total = contentRange ? parseInt(contentRange.split('/')[1]) : (Array.isArray(result.data) ? result.data.length : 0)
        const pages = Math.ceil(total / perPage) || 1
        return { status: 200, data: result.data, meta: { total, page, perPage, pages } }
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
        const res = await fetch(`${base}/`, { headers: baseHeaders })
        return res.ok
      } catch {
        return false
      }
    }
  }
}
