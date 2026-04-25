/**
 * @param {{ url: string, email: string, password: string }} opts
 * @returns {import('../../contracts/data.js').DataAdapter}
 */
export function createPocketbaseDataAdapter({ url, email, password }) {
  let token = null

  async function authenticate() {
    const res = await fetch(`${url}/api/admins/auth-with-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: email, password })
    })
    if (!res.ok) throw new Error('PocketBase auth failed')
    const json = await res.json()
    token = json.token
  }

  function authHeader() {
    return token ? { 'Authorization': token } : {}
  }

  async function request(method, path, body, retry = true) {
    try {
      const res = await fetch(`${url}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...authHeader() },
        body: body !== undefined ? JSON.stringify(body) : undefined
      })
      if (res.status === 429) return { signal: 'rate_limited', status: 429 }
      if (res.status === 401 && retry) {
        await authenticate()
        return request(method, path, body, false)
      }
      if (!res.ok) return { signal: 'down', status: res.status }
      const data = res.status === 204 ? null : await res.json()
      return { data, status: res.status }
    } catch {
      return { signal: 'down', status: 503 }
    }
  }

  function buildFilter(filters = {}) {
    const parts = Object.entries(filters).map(([k, v]) => `${k}="${v}"`)
    return parts.length ? `?filter=${encodeURIComponent(parts.join('&&'))}` : ''
  }

  return {
    id: url,
    name: 'PocketBaseDataAdapter',

    async query({ collection, action, id, body, filters, sort, page = 1, perPage = 20 }) {
      const base = `/api/collections/${collection}/records`

      if (action === 'list') {
        const filter = buildFilter(filters)
        const order = sort ? `&sort=${sort}` : ''
        const pagination = `${filter ? '&' : '?'}page=${page}&perPage=${perPage}`
        const result = await request('GET', `${base}${filter}${order}${pagination}`)
        if (result.signal) return { status: result.status, data: null, providerSignal: result.signal }
        return { status: 200, data: result.data?.items ?? result.data }
      }
      if (action === 'get') {
        const result = await request('GET', `${base}/${id}`)
        if (result.signal) return { status: result.status, data: null, providerSignal: result.signal }
        return { status: 200, data: result.data }
      }
      if (action === 'create') {
        const result = await request('POST', base, body)
        if (result.signal) return { status: result.status, data: null, providerSignal: result.signal }
        return { status: 201, data: result.data }
      }
      if (action === 'update') {
        const result = await request('PATCH', `${base}/${id}`, body)
        if (result.signal) return { status: result.status, data: null, providerSignal: result.signal }
        return { status: 200, data: result.data }
      }
      if (action === 'delete') {
        const result = await request('DELETE', `${base}/${id}`)
        if (result.signal) return { status: result.status, data: null, providerSignal: result.signal }
        return { status: 200, data: null }
      }
      return { status: 400, data: null, error: `Unknown action: ${action}` }
    },

    async healthCheck() {
      try {
        const res = await fetch(`${url}/api/health`)
        return res.ok
      } catch {
        return false
      }
    }
  }
}
