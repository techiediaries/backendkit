/**
 * @typedef {'healthy' | 'rate_limited' | 'down'} ProviderState
 * @typedef {'rotate' | 'single' | 'data-only'} ComputeMode
 *
 * @typedef {Object} BackendRequest
 * @property {string} path
 * @property {'GET'|'POST'|'PUT'|'PATCH'|'DELETE'} method
 * @property {Record<string,string>} [headers]
 * @property {unknown} [body]
 * @property {Record<string,string>} [params]
 * @property {string} [instanceId]
 *
 * @typedef {Object} PaginationMeta
 * @property {number} total
 * @property {number} page
 * @property {number} perPage
 * @property {number} pages
 *
 * @typedef {Object} BackendResponse
 * @property {number} status
 * @property {unknown} data
 * @property {string} [error]
 * @property {ProviderState} [providerSignal]
 * @property {PaginationMeta} [meta]
 *
 * @typedef {Object} ComputeAdapter
 * @property {string} id
 * @property {string} name
 * @property {number} priority
 * @property {boolean} enabled
 * @property {(req: BackendRequest) => Promise<BackendResponse>} invoke
 * @property {() => Promise<boolean>} healthCheck
 *
 * @typedef {Object} RegistryEntry
 * @property {ComputeAdapter} adapter
 * @property {ProviderState} state
 * @property {number} failCount
 *
 * @typedef {Object} ComputeRouterConfig
 * @property {ComputeMode} [mode]
 * @property {number} [maxRetries]
 * @property {number} [rateLimitCooldownMs]
 */
