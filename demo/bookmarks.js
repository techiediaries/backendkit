/**
 * Bookmarks API — reference implementation for BackendKit.
 *
 * Uses dataRouter.query() exclusively. The underlying provider (Supabase or
 * PocketBase) is determined by the config built in backendkit.config.js.
 * No provider-specific code lives here.
 */

import { loadConfig } from '../src/config-loader.js'
import { buildConfig } from './backendkit.config.js'

let _dataRouter = null

async function dr() {
  if (!_dataRouter) {
    const { dataRouter } = await loadConfig(buildConfig())
    _dataRouter = dataRouter
  }
  return _dataRouter
}

/**
 * @param {{ instanceId: string, page?: number, limit?: number, sort?: string }} opts
 * @returns {Promise<{ data: object[], meta: { total: number, page: number, limit: number, pages: number } }>}
 */
export async function listBookmarks({ instanceId, page = 1, limit = 20, sort = '-created_at' }) {
  const router = await dr()
  const res = await router.query({
    collection: 'bookmarks',
    action: 'list',
    filters: { instance_id: instanceId },
    page,
    perPage: limit,
    sort
  })
  const total = res.meta?.total ?? (Array.isArray(res.data) ? res.data.length : 0)
  const pages = Math.ceil(total / limit) || 1
  return {
    data: res.data ?? [],
    meta: { total, page, limit, pages }
  }
}

/**
 * @param {{ instanceId: string, id: string }} opts
 * @returns {Promise<{ status: number, data: object|null }>}
 */
export async function getBookmark({ instanceId, id }) {
  const router = await dr()
  const res = await router.query({
    collection: 'bookmarks',
    action: 'get',
    id,
    filters: { instance_id: instanceId }
  })
  if (!res.data) return { status: 404, data: null }
  return { status: 200, data: res.data }
}

/**
 * @param {{ instanceId: string, url: string, title: string, description?: string, tags?: string[] }} opts
 * @returns {Promise<{ status: number, data: object }>}
 */
export async function createBookmark({ instanceId, url, title, description = null, tags = [] }) {
  const router = await dr()
  const res = await router.query({
    collection: 'bookmarks',
    action: 'create',
    body: {
      instance_id: instanceId,
      url,
      title,
      description,
      tags,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }
  })
  return { status: res.status, data: res.data }
}

/**
 * @param {{ instanceId: string, id: string, title?: string, description?: string, tags?: string[] }} opts
 * @returns {Promise<{ status: number, data: object }>}
 */
export async function updateBookmark({ instanceId, id, ...updates }) {
  const router = await dr()
  const res = await router.query({
    collection: 'bookmarks',
    action: 'update',
    id,
    body: { ...updates, updated_at: new Date().toISOString() }
  })
  return { status: res.status, data: res.data }
}

/**
 * @param {{ instanceId: string, id: string }} opts
 * @returns {Promise<{ status: number }>}
 */
export async function deleteBookmark({ instanceId, id }) {
  const router = await dr()
  const res = await router.query({
    collection: 'bookmarks',
    action: 'delete',
    id
  })
  return { status: res.status }
}
