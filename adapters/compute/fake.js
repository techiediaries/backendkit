/**
 * @param {{ id?: string, priority?: number, enabled?: boolean, failWith?: import('../../contracts/compute.js').ProviderState|null, response?: Partial<import('../../contracts/compute.js').BackendResponse> }} [opts]
 * @returns {import('../../contracts/compute.js').ComputeAdapter}
 */
export function makeFakeComputeAdapter({
  id = 'fake',
  priority = 0,
  enabled = true,
  failWith = null,
  response = {}
} = {}) {
  return {
    id,
    name: `Fake(${id})`,
    priority,
    enabled,
    async invoke() {
      if (failWith) return { status: 429, data: null, providerSignal: failWith }
      return { status: 200, data: {}, ...response }
    },
    async healthCheck() {
      return failWith !== 'down'
    }
  }
}
