/**
 * @param {{ connectionString: string }} opts
 * @returns {import('../../contracts/data.js').DataAdapter}
 */
export function createNeonAdapter({ connectionString }) {
  // Neon serverless HTTP endpoint derived from connection string
  // postgres://user:pass@host/db → https://host/sql
  const match = connectionString.match(/[@]([^/]+)/)
  const host = match ? match[1] : connectionString
  const httpUrl = `https://${host}/sql`

  // Extract credentials from connection string
  const credMatch = connectionString.match(/postgres:\/\/([^:]+):([^@]+)@/)
  const [, user = '', pass = ''] = credMatch ?? []

  async function sql(query, params = []) {
    try {
      const res = await fetch(httpUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${btoa(`${user}:${pass}`)}`
        },
        body: JSON.stringify({ query, params })
      })
      if (res.status === 429) return { signal: 'rate_limited' }
      if (!res.ok) return { signal: 'down' }
      const json = await res.json()
      return { rows: json.rows ?? [] }
    } catch {
      return { signal: 'down' }
    }
  }

  function buildWhere(filters = {}) {
    const entries = Object.entries(filters)
    if (!entries.length) return { clause: '', params: [] }
    const clause = 'WHERE ' + entries.map(([k], i) => `${k} = $${i + 1}`).join(' AND ')
    return { clause, params: entries.map(([, v]) => v) }
  }

  return {
    id: connectionString,
    name: 'NeonAdapter',

    async query({ collection, action, id, body, filters, sort, page = 1, perPage = 20 }) {
      if (action === 'list') {
        const { clause, params } = buildWhere(filters)
        const order = sort ? ` ORDER BY ${sort}` : ''
        const limit = ` LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`
        const result = await sql(`SELECT * FROM ${collection} ${clause}${order}${limit}`.trim(), params)
        if (result.signal) return { status: result.signal === 'rate_limited' ? 429 : 503, data: null, providerSignal: result.signal }
        return { status: 200, data: result.rows }
      }
      if (action === 'get') {
        const result = await sql(`SELECT * FROM ${collection} WHERE id = $1`, [id])
        if (result.signal) return { status: result.signal === 'rate_limited' ? 429 : 503, data: null, providerSignal: result.signal }
        return { status: 200, data: result.rows[0] ?? null }
      }
      if (action === 'create') {
        const keys = Object.keys(body)
        const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ')
        const result = await sql(
          `INSERT INTO ${collection} (${keys.join(', ')}) VALUES (${placeholders}) RETURNING *`,
          keys.map(k => body[k])
        )
        if (result.signal) return { status: result.signal === 'rate_limited' ? 429 : 503, data: null, providerSignal: result.signal }
        return { status: 201, data: result.rows[0] ?? body }
      }
      if (action === 'update') {
        const keys = Object.keys(body)
        const set = keys.map((k, i) => `${k} = $${i + 1}`).join(', ')
        const result = await sql(
          `UPDATE ${collection} SET ${set} WHERE id = $${keys.length + 1} RETURNING *`,
          [...keys.map(k => body[k]), id]
        )
        if (result.signal) return { status: result.signal === 'rate_limited' ? 429 : 503, data: null, providerSignal: result.signal }
        return { status: 200, data: result.rows[0] ?? body }
      }
      if (action === 'delete') {
        const result = await sql(`DELETE FROM ${collection} WHERE id = $1`, [id])
        if (result.signal) return { status: result.signal === 'rate_limited' ? 429 : 503, data: null, providerSignal: result.signal }
        return { status: 200, data: null }
      }
      return { status: 400, data: null, error: `Unknown action: ${action}` }
    },

    async healthCheck() {
      const result = await sql('SELECT 1')
      return !result.signal
    }
  }
}
