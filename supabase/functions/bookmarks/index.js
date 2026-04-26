/**
 * Supabase Edge Function — Bookmarks API
 *
 * Handles the same five routes as demo/server.js but runs on Deno (Supabase's
 * edge runtime) instead of Node.js. The business logic is identical — both
 * files import from demo/bookmarks.js and call the same five functions.
 *
 * Supabase Edge Functions natively support Node.js built-in modules, so
 * BackendKit's config-loader (which uses node:fs/promises) works without any
 * special flags.
 *
 * Environment variables injected automatically by Supabase:
 *   SUPABASE_URL      — your project URL
 *   SUPABASE_ANON_KEY — public anon key
 * Add via `supabase secrets set`:
 *   SUPABASE_SERVICE_KEY — service role key (needed for writes)
 */

import { randomUUID } from 'node:crypto'
import {
  listBookmarks,
  getBookmark,
  createBookmark,
  updateBookmark,
  deleteBookmark
} from '../../demo/bookmarks.js'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, X-Bk-Instance',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS'
}

function json(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS }
  })
}

Deno.serve(async (req) => {
  // CORS preflight — browsers send this before POST/PATCH
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS })
  }

  // Supabase routes the function to /functions/v1/bookmarks
  // The URL seen here is everything after that prefix.
  const url = new URL(req.url)
  const instanceId = req.headers.get('x-bk-instance') ?? randomUUID()

  try {
    // GET /bookmarks?page=1&limit=20
    if (req.method === 'GET' && url.pathname === '/bookmarks') {
      const page  = parseInt(url.searchParams.get('page')  ?? '1')
      const limit = parseInt(url.searchParams.get('limit') ?? '20')
      return json(200, await listBookmarks({ instanceId, page, limit }))
    }

    // POST /bookmarks
    if (req.method === 'POST' && url.pathname === '/bookmarks') {
      const body = await req.json()
      if (!body.url || !body.title) return json(400, { error: 'url and title are required' })
      const result = await createBookmark({ instanceId, ...body })
      return json(result.status, result)
    }

    const idMatch = url.pathname.match(/^\/bookmarks\/([^/]+)$/)

    // GET /bookmarks/:id
    if (req.method === 'GET' && idMatch) {
      const result = await getBookmark({ instanceId, id: idMatch[1] })
      return json(result.status, result)
    }

    // PATCH /bookmarks/:id
    if (req.method === 'PATCH' && idMatch) {
      const body = await req.json()
      const result = await updateBookmark({ instanceId, id: idMatch[1], ...body })
      return json(result.status, result)
    }

    // DELETE /bookmarks/:id
    if (req.method === 'DELETE' && idMatch) {
      const result = await deleteBookmark({ instanceId, id: idMatch[1] })
      return json(result.status, result)
    }

    return json(404, { error: 'Not found' })

  } catch (err) {
    console.error(err)
    return json(500, { error: 'Internal server error' })
  }
})
