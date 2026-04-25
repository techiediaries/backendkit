export function createRegistry() {
  /** @type {Map<string, import('../contracts/compute.js').RegistryEntry>} */
  const entries = new Map()

  return {
    /** @param {import('../contracts/compute.js').ComputeAdapter} adapter */
    add(adapter) {
      if (entries.has(adapter.id)) throw new Error(`Adapter '${adapter.id}' already registered`)
      entries.set(adapter.id, { adapter, state: 'healthy', failCount: 0 })
    },

    /** @param {string} id */
    remove(id) {
      if (!entries.has(id)) throw new Error(`Adapter '${id}' not found`)
      entries.delete(id)
    },

    /** @param {string} id @returns {import('../contracts/compute.js').RegistryEntry | null} */
    get(id) {
      return entries.get(id) ?? null
    },

    /** @returns {import('../contracts/compute.js').RegistryEntry[]} */
    list() {
      return [...entries.values()]
        .filter(e => e.adapter.enabled)
        .sort((a, b) => a.adapter.priority - b.adapter.priority)
    },

    /**
     * @param {string} id
     * @param {import('../contracts/compute.js').ProviderState} state
     */
    setState(id, state) {
      const entry = entries.get(id)
      if (!entry) throw new Error(`Adapter '${id}' not found`)
      entry.state = state
    },

    /** @param {string} id @returns {import('../contracts/compute.js').ProviderState | null} */
    getState(id) {
      return entries.get(id)?.state ?? null
    }
  }
}
