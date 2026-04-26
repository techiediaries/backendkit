import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import {
  listBookmarks,
  getBookmark,
  createBookmark,
  updateBookmark,
  deleteBookmark
} from './bookmarks.js'

const PORT = process.env.PORT ?? 3001

async function readBody(req) {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      try { resolve(JSON.parse(body)) }
      catch { resolve({}) }
    })
  })
}

function send(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Bk-Instance',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS'
  })
  res.end(JSON.stringify(data))
}

function getInstanceId(req) {
  return req.headers['x-bk-instance'] ?? randomUUID()
}

const server = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {})

  const url = new URL(req.url, `http://localhost:${PORT}`)
  const instanceId = getInstanceId(req)

  try {
    // GET /api/bookmarks?page=1&limit=20
    if (req.method === 'GET' && url.pathname === '/api/bookmarks') {
      const page  = parseInt(url.searchParams.get('page')  ?? '1')
      const limit = parseInt(url.searchParams.get('limit') ?? '20')
      const result = await listBookmarks({ instanceId, page, limit })
      return send(res, 200, result)
    }

    // POST /api/bookmarks
    if (req.method === 'POST' && url.pathname === '/api/bookmarks') {
      const body = await readBody(req)
      if (!body.url || !body.title) {
        return send(res, 400, { error: 'url and title are required' })
      }
      const result = await createBookmark({ instanceId, ...body })
      return send(res, result.status, result)
    }

    const idMatch = url.pathname.match(/^\/api\/bookmarks\/([^/]+)$/)

    // GET /api/bookmarks/:id
    if (req.method === 'GET' && idMatch) {
      const result = await getBookmark({ instanceId, id: idMatch[1] })
      return send(res, result.status, result)
    }

    // PATCH /api/bookmarks/:id
    if (req.method === 'PATCH' && idMatch) {
      const body = await readBody(req)
      const result = await updateBookmark({ instanceId, id: idMatch[1], ...body })
      return send(res, result.status, result)
    }

    // DELETE /api/bookmarks/:id
    if (req.method === 'DELETE' && idMatch) {
      const result = await deleteBookmark({ instanceId, id: idMatch[1] })
      return send(res, result.status, result)
    }

    send(res, 404, { error: 'Not found' })

  } catch (err) {
    console.error(err)
    send(res, 500, { error: 'Internal server error' })
  }
})

server.listen(PORT, () => {
  console.log(`Bookmarks server → http://localhost:${PORT}`)
  console.log(`API             → http://localhost:${PORT}/api/bookmarks`)
})
