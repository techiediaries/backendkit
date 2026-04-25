/**
 * @param {ReturnType<import('./schema-registry.js').createSchemaRegistry>} schemaRegistry
 */
export function createDataRouter(schemaRegistry) {
  return {
    /** @param {import('../contracts/data.js').DataQuery} dataQuery */
    async query(dataQuery) {
      const { collection, action } = dataQuery
      const targets = await schemaRegistry.resolve(collection, action)

      if (targets.length === 1) {
        return targets[0].query(dataQuery)
      }

      // replicated write: dispatch to all, return first result
      const results = await Promise.all(targets.map(a => a.query(dataQuery)))
      return results[0]
    }
  }
}
