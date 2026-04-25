const WRITE_ACTIONS = new Set(['create', 'update', 'delete'])

/**
 * @param {import('../contracts/data.js').DataRouterConfig} config
 * @param {import('../contracts/data.js').DataAdapter[]} adapters
 */
export function createSchemaRegistry({ strategy, defaultProviderId, collections = {} }, adapters) {
  const adapterMap = new Map(adapters.map(a => [a.id, a]))

  const defaultAdapter = adapterMap.get(defaultProviderId)
  if (!defaultAdapter) throw new Error(`Default provider "${defaultProviderId}" not found`)

  if (strategy === 'sharded') {
    for (const [collection, providerId] of Object.entries(collections)) {
      if (!adapterMap.has(providerId)) {
        throw new Error(`Unknown provider id "${providerId}" for collection "${collection}"`)
      }
    }
  }

  return {
    /**
     * @param {string} collection
     * @param {import('../contracts/data.js').DataQuery['action']} action
     * @returns {Promise<import('../contracts/data.js').DataAdapter[]>}
     */
    async resolve(collection, action) {
      const isWrite = WRITE_ACTIONS.has(action)

      if (strategy === 'primary') {
        return [defaultAdapter]
      }

      if (strategy === 'sharded') {
        const providerId = collections[collection]
        return [providerId ? adapterMap.get(providerId) : defaultAdapter]
      }

      if (strategy === 'replicated') {
        const all = [...adapterMap.values()]
        if (isWrite) return all
        for (const adapter of all) {
          if (await adapter.healthCheck()) return [adapter]
        }
        throw new Error('No healthy data provider available')
      }

      if (strategy === 'read-fallback') {
        if (isWrite) return [defaultAdapter]
        const ordered = [defaultAdapter, ...[...adapterMap.values()].filter(a => a.id !== defaultProviderId)]
        for (const adapter of ordered) {
          if (await adapter.healthCheck()) return [adapter]
        }
        throw new Error('No healthy data provider available')
      }

      return [defaultAdapter]
    }
  }
}
