/**
 * @typedef {'primary' | 'sharded' | 'replicated' | 'read-fallback'} DataStrategy
 *
 * @typedef {Object} DataQuery
 * @property {string} collection
 * @property {'list'|'get'|'create'|'update'|'delete'} action
 * @property {string} [id]
 * @property {unknown} [body]
 * @property {Record<string,string>} [filters]
 * @property {string} [sort]
 * @property {number} [page]
 * @property {number} [perPage]
 *
 * @typedef {Object} DataAdapter
 * @property {string} id
 * @property {string} name
 * @property {(query: DataQuery) => Promise<import('./compute.js').BackendResponse>} query
 * @property {() => Promise<boolean>} healthCheck
 *
 * @typedef {Object} DataRouterConfig
 * @property {DataStrategy} strategy
 * @property {string} defaultProviderId
 * @property {Record<string, string>} collections
 */
