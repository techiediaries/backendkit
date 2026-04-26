/**
 * Bookmarks app — route definitions.
 *
 * This file is the only place routes are defined. It exports a single handler
 * that works on any runtime: Node.js (via serve()), Supabase Edge Functions
 * (via Deno.serve()), and Cloudflare Workers (via export default { fetch }).
 */

import { createHandler } from '../src/handler.js'
import {
  listBookmarks,
  getBookmark,
  createBookmark,
  updateBookmark,
  deleteBookmark
} from './bookmarks.js'

export default createHandler([
  // GET /bookmarks?page=1&limit=20
  ['GET', /^\/bookmarks$/, async ({ instanceId, query }) => {
    const page  = parseInt(query.get('page')  ?? '1')
    const limit = parseInt(query.get('limit') ?? '20')
    return listBookmarks({ instanceId, page, limit })
  }],

  // POST /bookmarks  { url, title, description?, tags? }
  ['POST', /^\/bookmarks$/, async ({ instanceId, body }) => {
    if (!body.url || !body.title) return { status: 400, error: 'url and title are required' }
    return createBookmark({ instanceId, ...body })
  }],

  // GET /bookmarks/:id
  ['GET', /^\/bookmarks\/(?<id>[^/]+)$/, async ({ instanceId, params }) => {
    return getBookmark({ instanceId, id: params.id })
  }],

  // PATCH /bookmarks/:id  { title?, description?, tags? }
  ['PATCH', /^\/bookmarks\/(?<id>[^/]+)$/, async ({ instanceId, params, body }) => {
    return updateBookmark({ instanceId, id: params.id, ...body })
  }],

  // DELETE /bookmarks/:id
  ['DELETE', /^\/bookmarks\/(?<id>[^/]+)$/, async ({ instanceId, params }) => {
    return deleteBookmark({ instanceId, id: params.id })
  }],
])
