/**
 * @param {{ url: string, authToken: string }} opts
 * @returns {import('../../contracts/data.js').DataAdapter}
 */
export function createTursoAdapter({ url, authToken }) {
  async function sql(query, args = []) {
    const res = await fetch(`${url}/v2/pipeline`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${authToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql: query, args } }] })
    })
    if (res.status === 429) return { signal: 'rate_limited' }
    if (!res.ok) return { signal: 'down' }
    const json = await res.json()
    return { rows: json.results?.[0]?.response?.result?.rows ?? [] }
  }

  function buildWhere(filters = {}) {
    const entries = Object.entries(filters)
    if (!entries.length) return { clause: '', args: [] }
    const clause = 'WHERE ' + entries.map(([k]) => `${k} = ?`).join(' AND ')
    const args = entries.map(([, v]) => ({ type: 'text', value: String(v) }))
    return { clause, args }
  }

  return {
    id: url,
    name: 'TursoAdapter',

    async query({ collection, action, id, body, filters, sort, page = 1, perPage = 20 }) {
      try {
        if (action === 'list') {
          const { clause, args } = buildWhere(filters)
          const order = sort ? ` ORDER BY ${sort}` : ''
          const limit = ` LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`
          const result = await sql(`SELECT * FROM ${collection} ${clause}${order}${limit}`.trim(), args)
          if (result.signal) return { status: result.signal === 'rate_limited' ? 429 : 503, data: null, providerSignal: result.signal }
          return { status: 200, data: result.rows }
        }
        if (action === 'get') {
          const result = await sql(`SELECT * FROM ${collection} WHERE id = ?`, [{ type: 'text', value: id }])
          if (result.signal) return { status: result.signal === 'rate_limited' ? 429 : 503, data: null, providerSignal: result.signal }
          return { status: 200, data: result.rows[0] ?? null }
        }
        if (action === 'create') {
          const keys = Object.keys(body)
          const placeholders = keys.map(() => '?').join(', ')
          const args = keys.map(k => ({ type: 'text', value: String(body[k]) }))
          const result = await sql(`INSERT INTO ${collection} (${keys.join(', ')}) VALUES (${placeholders})`, args)
          if (result.signal) return { status: result.signal === 'rate_limited' ? 429 : 503, data: null, providerSignal: result.signal }
          return { status: 201, data: body }
        }
        if (action === 'update') {
          const keys = Object.keys(body)
          const set = keys.map(k => `${k} = ?`).join(', ')
          const args = [...keys.map(k => ({ type: 'text', value: String(body[k]) })), { type: 'text', value: id }]
          const result = await sql(`UPDATE ${collection} SET ${set} WHERE id = ?`, args)
          if (result.signal) return { status: result.signal === 'rate_limited' ? 429 : 503, data: null, providerSignal: result.signal }
          return { status: 200, data: body }
        }
        if (action === 'delete') {
          const result = await sql(`DELETE FROM ${collection} WHERE id = ?`, [{ type: 'text', value: id }])
          if (result.signal) return { status: result.signal === 'rate_limited' ? 429 : 503, data: null, providerSignal: result.signal }
          return { status: 200, data: null }
        }
        return { status: 400, data: null, error: `Unknown action: ${action}` }
      } catch {
        return { status: 503, data: null, providerSignal: 'down' }
      }
    },

    async healthCheck() {
      try {
        const result = await sql('SELECT 1')
        return !result.signal
      } catch {
        return false
      }
    }
  }
}
