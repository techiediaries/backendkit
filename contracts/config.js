/**
 * @typedef {Object} ComputeProviderConfig
 * @property {string} type
 * @property {string} id
 * @property {boolean} enabled
 * @property {number} priority
 * @property {Record<string,string>} [options]
 *
 * @typedef {Object} DataProviderConfig
 * @property {string} type
 * @property {string} id
 * @property {Record<string,string>} [options]
 *
 * @typedef {Object} BackendKitConfig
 * @property {{ mode: import('./compute.js').ComputeMode, providers: ComputeProviderConfig[], router: import('./compute.js').ComputeRouterConfig }} compute
 * @property {{ strategy: import('./data.js').DataStrategy, providers: DataProviderConfig[], schema: { default: string, collections: Record<string,string> } }} data
 * @property {{ type: string, secret: string, expiresIn: string } | null} [auth]
 */
