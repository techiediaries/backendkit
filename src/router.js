import { createRotator } from './rotator.js'

export class ProviderExhaustedError extends Error {
  constructor() { super('All compute providers are unavailable') }
}

/**
 * @param {ReturnType<import('./registry.js').createRegistry>} registry
 * @param {{ query: Function } | null} dataRouter
 * @param {import('../contracts/compute.js').ComputeRouterConfig} [config]
 */
export function createRouter(registry, dataRouter = null, config = {}) {
  const { mode = 'rotate', maxRetries = 2 } = config
  const rotator = createRotator(registry)

  return {
    /** @param {import('../contracts/compute.js').BackendRequest} request */
    async call(request) {
      if (mode === 'data-only') {
        if (!dataRouter) throw new Error('data-only mode requires a dataRouter')
        return dataRouter.query(request)
      }

      if (mode === 'single') {
        const entry = registry.list()[0]
        if (!entry) throw new ProviderExhaustedError()
        const response = await entry.adapter.invoke(request)
        if (response.providerSignal) throw new ProviderExhaustedError()
        return response
      }

      // rotate mode
      let attempts = 0
      while (attempts <= maxRetries) {
        const entry = rotator.nextHealthy()
        if (!entry) throw new ProviderExhaustedError()

        const response = await entry.adapter.invoke(request)

        if (response.providerSignal === 'rate_limited') {
          rotator.markLimited(entry.adapter.id)
          attempts++
          continue
        }
        if (response.providerSignal === 'down') {
          rotator.markDown(entry.adapter.id)
          attempts++
          continue
        }

        return response
      }

      throw new ProviderExhaustedError()
    }
  }
}
