/** @param {ReturnType<import('./registry.js').createRegistry>} registry */
export function createRotator(registry) {
  return {
    /** @param {string} id */
    markLimited(id) {
      registry.setState(id, 'rate_limited')
    },

    /** @param {string} id */
    markDown(id) {
      registry.setState(id, 'down')
    },

    /** @param {string} id */
    markHealthy(id) {
      registry.setState(id, 'healthy')
    },

    /** @returns {import('../contracts/compute.js').RegistryEntry | null} */
    nextHealthy() {
      return registry.list().find(e => e.state === 'healthy') ?? null
    }
  }
}
