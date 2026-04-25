# Phase 1 — ComputeRouter + Registry + Rotator

**Status:** COMPLETE — 28/28 tests passing

**Contracts first:** `contracts/compute.js`
**Files:** `src/registry.js`, `src/router.js`, `src/rotator.js`
**Fake:** `adapters/compute/fake.js`
**Tests:** `tests/phase1/router.test.js`
**Exit criteria:** contracts parse + 28 passing tests

---

## `contracts/compute.js`

```js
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
 * @typedef {Object} BackendResponse
 * @property {number} status
 * @property {unknown} data
 * @property {string} [error]
 * @property {ProviderState} [providerSignal]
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
```

---

## `adapters/compute/fake.js`

```js
export function makeFakeComputeAdapter({ id = 'fake', priority = 0, enabled = true, failWith = null, response = {} } = {}) {
  return {
    id, name: `Fake(${id})`, priority, enabled,
    async invoke() {
      if (failWith) return { status: 429, data: null, providerSignal: failWith }
      return { status: 200, data: {}, ...response }
    },
    async healthCheck() { return failWith !== 'down' }
  }
}
```

---

## Test cases (28)

```
Registry (8):
  add → list contains entry
  disabled adapter → excluded from list
  remove → gone from list
  setState rate_limited → persists
  list sorted by priority ascending
  list only enabled adapters
  get unknown id → null
  add duplicate id → throws

Rotator (6):
  markLimited → state rate_limited
  markDown → state down
  markHealthy → state healthy
  nextHealthy skips rate_limited
  nextHealthy skips down
  all unavailable → returns null

Router — rotate mode (8):
  picks priority-0 first
  rotates on rate_limited signal
  rotates on down signal
  all limited → throws ProviderExhaustedError
  maxRetries respected
  request passed through unchanged
  marks adapter after signal
  response returned as-is

Router — single mode (3):
  uses first enabled adapter only
  no rotation on rate_limited
  throws immediately on failure

Router — data-only mode (3):
  bypasses compute registry entirely
  calls dataRouter.query directly
  returns dataRouter response
```
