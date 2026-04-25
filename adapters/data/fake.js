/**
 * @param {{ id?: string, healthy?: boolean, failWith?: string|null, responses?: Record<string,unknown> }} [opts]
 * @returns {import('../../contracts/data.js').DataAdapter}
 */
export function makeFakeDataAdapter({ id = 'fake-data', healthy = true, failWith = null, responses = {} } = {}) {
  return {
    id,
    name: `FakeData(${id})`,
    async query({ collection, action, id: recordId }) {
      if (failWith) return { status: 429, data: null, providerSignal: failWith }
      const key = `${collection}.${action}${recordId ? `.${recordId}` : ''}`
      return responses[key] ?? { status: 200, data: [] }
    },
    async healthCheck() { return healthy }
  }
}
