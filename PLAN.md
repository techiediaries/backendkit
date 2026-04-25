# BackendKit — Full Phase Plan

Provider-agnostic backend abstraction. One call interface; any provider; automatic rotation on rate-limit.

---

## The Core Abstraction

```
App code
  └─ BackendKit.call(request)
       └─ Router
            ├─ picks best available adapter (by priority + health)
            └─ on RATE_LIMITED/DOWN → Rotator promotes next adapter
                 ├─ PocketbaseAdapter  (self-hosted)
                 ├─ VercelAdapter      (free tier)
                 ├─ CloudflareAdapter  (free tier)
                 ├─ NetlifyAdapter     (free tier)
                 └─ RailwayAdapter     (free tier)
```

App code never imports an adapter directly. It only calls `BackendKit.call()`.

---

## Phase 0 — Contracts (no logic, no I/O)

**File:** `contracts.js`

All types as JSDoc `@typedef`. Nothing exported except types.

```js
/**
 * @typedef {'healthy' | 'rate_limited' | 'down'} ProviderState
 *
 * @typedef {Object} BackendRequest
 * @property {string} path         — e.g. "/api/users"
 * @property {'GET'|'POST'|'PUT'|'PATCH'|'DELETE'} method
 * @property {Record<string,string>} [headers]
 * @property {unknown} [body]
 * @property {Record<string,string>} [params]
 *
 * @typedef {Object} BackendResponse
 * @property {number} status
 * @property {unknown} data
 * @property {string} [error]
 * @property {ProviderState} [providerSignal]  — adapter sets this on limit-hit
 *
 * @typedef {Object} ProviderAdapter
 * @property {string} id
 * @property {string} name
 * @property {number} priority          — lower = preferred
 * @property {(req: BackendRequest) => Promise<BackendResponse>} invoke
 * @property {() => Promise<boolean>} healthCheck
 *
 * @typedef {Object} RegistryEntry
 * @property {ProviderAdapter} adapter
 * @property {ProviderState} state
 * @property {number} failCount
 *
 * @typedef {Object} RouterConfig
 * @property {number} [maxRetries]         — default 2
 * @property {number} [rateLimitCooldownMs]— ms before retrying a rate-limited provider
 * @property {boolean} [autoRotate]        — default true
 */
```

**Exit criteria:** file parses with zero errors. No tests needed (no logic).

---

## Phase 1 — Core Router + Registry + Rotator (pure logic, Vitest)

**Files:** `src/registry.js`, `src/router.js`, `src/rotator.js`
**Test file:** `tests/phase1/router.test.js`
**Fake adapter:** `adapters/fake.js`
**Exit criteria:** 24 passing tests

### `adapters/fake.js`
```js
// Null adapter — configurable response and state signal for tests
export function makeFakeAdapter({ id = 'fake', priority = 0, response = {}, failWith = null } = {}) {
  return {
    id, name: `Fake(${id})`, priority,
    async invoke() {
      if (failWith) return { status: 429, data: null, providerSignal: failWith }
      return { status: 200, data: {}, ...response }
    },
    async healthCheck() { return failWith !== 'down' }
  }
}
```

### `src/registry.js`
- `createRegistry()` → `{ add(adapter), remove(id), get(id), list(), setState(id, state), getState(id) }`
- `list()` returns entries sorted by priority ascending

### `src/router.js`
- `createRouter(registry, config)` → `{ call(request) }`
- `call` picks first healthy adapter → calls `invoke` → on `providerSignal: 'rate_limited'` marks it, tries next
- Returns `BackendResponse` (from whatever adapter succeeds)

### `src/rotator.js`
- `createRotator(registry)` → `{ markLimited(id), markDown(id), markHealthy(id), nextHealthy() }`
- Rotator is stateless beyond what registry stores — just the promotion logic

### Test cases (24)
```
Registry (8):
  add → list contains entry
  add duplicate id → throws
  remove → list no longer contains
  remove unknown → throws
  setState healthy → getState returns healthy
  setState rate_limited → getState returns rate_limited
  list sorted by priority
  get unknown id → null

Rotator (6):
  markLimited → state is rate_limited
  markDown → state is down
  markHealthy → state is healthy
  nextHealthy skips rate_limited
  nextHealthy skips down
  nextHealthy returns null when all unavailable

Router (10):
  calls adapter with priority 0 first
  returns response from adapter
  on rate_limited signal → rotates to next adapter
  on down signal → rotates to next adapter
  all adapters rate_limited → throws ProviderExhaustedError
  maxRetries respected
  request passed through to adapter unchanged
  response returned as-is from adapter
  marks adapter rate_limited after signal
  healthy adapter after rotation is used
```

---

## Phase 2 — PocketBase Adapter

**File:** `adapters/pocketbase.js`
**Test file:** `tests/phase2/pocketbase.test.js`
**Exit criteria:** 14 passing tests (unit with fetch mock) + manual smoke test against local PocketBase

### Interface
```js
export function createPocketbaseAdapter({ url, email, password, priority = 0 })
// Returns a ProviderAdapter
```

### Capabilities
- Auth (email/password → JWT stored in memory)
- CRUD: GET, POST, PATCH, DELETE on any collection path
- Translates HTTP 429 → `providerSignal: 'rate_limited'`
- Translates network error → `providerSignal: 'down'`
- `healthCheck()` pings `/api/health`

### Request → PocketBase mapping
```
GET  /api/{collection}          → list records
GET  /api/{collection}/{id}     → single record
POST /api/{collection}          → create
PATCH /api/{collection}/{id}    → update
DELETE /api/{collection}/{id}   → delete
```

### Test cases (14)
```
creates adapter with correct id
healthCheck returns true on 200
healthCheck returns false on network error
GET list maps to correct PocketBase URL
GET single maps correctly
POST maps correctly with body
PATCH maps correctly
DELETE maps correctly
auth token attached to requests after login
401 triggers re-auth once
429 returns providerSignal: rate_limited
500 returns providerSignal: down
network timeout returns providerSignal: down
response data passed through correctly
```

---

## Phase 3 — Vercel Adapter

**File:** `adapters/vercel.js`
**Test file:** `tests/phase3/vercel.test.js`
**Exit criteria:** 10 passing tests

### Interface
```js
export function createVercelAdapter({ projectUrl, token, priority = 1 })
```

### Capabilities
- Invokes Vercel serverless functions via `fetch(projectUrl + path)`
- Bearer token auth via `Authorization` header
- `X-RateLimit-Remaining: 0` header → `providerSignal: 'rate_limited'`
- Respects `Retry-After` header (stores cooldown)
- `healthCheck()` fetches `/api/health` or `/api/ping`

### Test cases (10)
```
sends request to correct URL
attaches Authorization header
GET passes query params
POST passes body as JSON
rate limit header detection → providerSignal
healthCheck 200 → true
healthCheck non-200 → false
network error → providerSignal: down
response status and data returned
path prefixed with projectUrl
```

---

## Phase 4 — Cloudflare Workers Adapter

**File:** `adapters/cloudflare.js`
**Test file:** `tests/phase4/cloudflare.test.js`
**Exit criteria:** 12 passing tests

### Interface
```js
export function createCloudflareAdapter({ workerUrl, apiToken, accountId, priority = 2 })
```

### Capabilities
- Invokes deployed Workers via `fetch(workerUrl + path)`
- `CF-Ray` header present confirms Cloudflare routing
- `429` response → `providerSignal: 'rate_limited'`
- KV access path support: `GET /kv/{namespace}/{key}`, `PUT /kv/{namespace}/{key}`
- `healthCheck()` via lightweight ping route

### Test cases (12)
```
sends to correct worker URL
attaches auth header
GET maps correctly
POST maps with body
KV GET maps to correct path
KV PUT maps correctly
429 → providerSignal: rate_limited
non-CF response still works (passthrough)
healthCheck true on 200
healthCheck false on error
network error → providerSignal: down
CF-Ray header logged (does not affect routing)
```

---

## Phase 5 — Additional Adapters

**Files:** `adapters/netlify.js`, `adapters/railway.js`, `adapters/render.js`, `adapters/supabase.js`

Each follows the same pattern as Phase 3 (URL + token). Differences:
- **Netlify:** function invocation via `/.netlify/functions/{name}`; rate limit via `X-RateLimit-*` headers
- **Railway:** REST API proxy; detect 503 as `down` (cold start)
- **Render:** same as Railway; 503 cold-start handling
- **Supabase:** REST via `https://{project}.supabase.co/rest/v1/{table}`; uses `apikey` header; PostgREST query params supported

**Exit criteria:** 8 tests per adapter (32 total)

---

## Phase 6 — Config-Driven Setup

**File:** `src/config-loader.js`, `backendkit.config.json` (template)
**Test file:** `tests/phase6/config.test.js`
**Exit criteria:** 14 passing tests

### Config format
```json
{
  "providers": [
    {
      "type": "pocketbase",
      "id": "pb-main",
      "priority": 0,
      "url": "https://my-pb.fly.dev",
      "email": "${PB_EMAIL}",
      "password": "${PB_PASSWORD}"
    },
    {
      "type": "vercel",
      "id": "vercel-main",
      "priority": 1,
      "projectUrl": "https://my-app.vercel.app",
      "token": "${VERCEL_TOKEN}"
    },
    {
      "type": "cloudflare",
      "id": "cf-worker",
      "priority": 2,
      "workerUrl": "https://my-worker.workers.dev",
      "apiToken": "${CF_TOKEN}"
    }
  ],
  "router": {
    "maxRetries": 3,
    "rateLimitCooldownMs": 60000,
    "autoRotate": true
  }
}
```

### `src/config-loader.js`
- `loadConfig(pathOrObject)` → returns a fully wired `{ router, registry }` pair
- Resolves `${ENV_VAR}` placeholders from `process.env`
- Validates required fields per adapter type
- Unknown `type` → throws with list of valid types

### Test cases (14)
```
parses valid config
resolves env var placeholders
throws on missing required field
throws on unknown provider type
priority order preserved in registry
router config applied
multiple providers wired correctly
empty providers array → valid (zero adapters)
bad JSON path → throws with message
env var missing → throws with var name
config object (not path) accepted directly
returns working router (integration smoke)
adapters instantiated with correct args
router.maxRetries from config
```

---

## Phase 7 — CLI + Status Dashboard

**File:** `cli/index.js`
**Exit criteria:** manual test + 6 unit tests

### Commands
```bash
backendkit status              # show all providers + health + state
backendkit call GET /api/users # invoke through the router, print result
backendkit check <provider-id> # run healthCheck on one provider
backendkit rotate              # manually promote to next healthy provider
backendkit config validate     # validate backendkit.config.json
```

### Status output (example)
```
Provider         Priority  State          Health
──────────────── ────────  ─────────────  ──────
pb-main          0         healthy        ✓
vercel-main      1         rate_limited   ✗  (cooldown: 42s)
cf-worker        2         healthy        ✓
```

---

## What Never Changes (App Code)

```js
import { loadConfig } from 'backendkit/src/config-loader.js'

const { router } = await loadConfig('./backendkit.config.json')

const result = await router.call({
  method: 'GET',
  path: '/api/users',
  params: { page: '1' }
})

console.log(result.data)
```

Swap a provider: edit `backendkit.config.json`. Zero app code changes.

---

## Session Entry Points

| Phase | What to build | Start file | First test |
|-------|--------------|------------|------------|
| 0 | Types | `contracts.js` | none |
| 1 | Router logic | `src/router.js` | `tests/phase1/router.test.js` |
| 2 | PocketBase | `adapters/pocketbase.js` | `tests/phase2/pocketbase.test.js` |
| 3 | Vercel | `adapters/vercel.js` | `tests/phase3/vercel.test.js` |
| 4 | Cloudflare | `adapters/cloudflare.js` | `tests/phase4/cloudflare.test.js` |
| 5 | Other adapters | `adapters/*.js` | `tests/phase5/` |
| 6 | Config loader | `src/config-loader.js` | `tests/phase6/config.test.js` |
| 7 | CLI | `cli/index.js` | manual |
