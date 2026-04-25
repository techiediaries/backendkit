# BackendKit — Full Phase Plan

Provider-agnostic backend abstraction. One call interface; rotatable compute layer; swappable data/auth layer.

---

## Architecture: Two Layers, Not One

The critical distinction that makes rotation feasible:

```
App code
  └─ router.call({ method, path, body, auth? })
       │
       ├─ COMPUTE LAYER (rotatable — stateless, pure function-as-a-service)
       │    Router picks by priority, rotates on rate-limit
       │    ├─ CloudflareAdapter   (priority 0 — 100k req/day free)
       │    ├─ VercelAdapter       (priority 1 — 100 GB-hrs/month free)
       │    └─ NetlifyAdapter      (priority 2 — 125k invocations/month free)
       │
       └─ DATA LAYER (single active, swappable not rotatable)
            ├─ PocketBaseAdapter   (self-hosted — owns the DB, unlimited)
            └─ SupabaseAdapter     (managed — fallback if no self-hosting)
```

**Compute adapters** proxy requests to your deployed functions. They're stateless — rotate freely.
**Data adapter** is your single source of truth. Swap at config level, but only one is active at a time.
**PocketBase** is data-layer, not compute-layer. Cloudflare/Vercel functions call it as their database.

Config controls which layer is active and which compute adapters are enabled.

---

## Rotation: What's Real

| What rotates | Why it works |
|---|---|
| Vercel ↔ Cloudflare ↔ Netlify | All stateless; all call same data layer |
| Skip a provider via config | `enabled: false` removes it from the pool |
| Single-provider mode | Set only one compute adapter; rotation disabled |
| Data layer swap | Edit config; restart; zero app code changes |

| What does NOT rotate |Why |
|---|---|
| PocketBase ↔ Supabase | Different databases; data not synced |
| Auth state mid-session | Token from provider A is not valid at provider B |

---

## Auth: Minimalist + Swappable

Default auth is JWT — a shared secret, sign on login, verify on every request. No sessions, no cookies, no third-party service. One file, ~60 lines.

```
AuthAdapter interface:
  login(credentials)  → { token, user }
  verify(token)       → { user } | null
  logout(token)       → void   (no-op for JWT; for session-based: revoke)
  refresh(token)      → { token }
```

**Built-in adapters (ascending complexity):**

| Adapter | When to use |
|---|---|
| `JwtAuthAdapter` | Default. Stateless. Works across all compute providers. |
| `PocketbaseAuthAdapter` | When PocketBase is your data layer (uses its built-in auth). |
| `BetterAuthAdapter` | When you need OAuth2, magic links, sessions (plug-in later). |

The compute adapter attaches `Authorization: Bearer <token>` to upstream requests. The deployed function verifies it with the same shared secret. Auth travels with the request — provider-agnostic.

---

## Config Design (final)

```json
{
  "mode": "rotate",
  "compute": [
    { "type": "cloudflare", "id": "cf-main",  "enabled": true,  "priority": 0, "workerUrl": "https://my.workers.dev", "apiToken": "${CF_TOKEN}" },
    { "type": "vercel",     "id": "v-main",   "enabled": true,  "priority": 1, "projectUrl": "https://my.vercel.app", "token": "${VERCEL_TOKEN}" },
    { "type": "netlify",    "id": "net-main", "enabled": false, "priority": 2, "siteUrl": "https://my.netlify.app",   "token": "${NETLIFY_TOKEN}" }
  ],
  "data": {
    "type": "pocketbase",
    "url": "https://my-pb.fly.dev",
    "email": "${PB_EMAIL}",
    "password": "${PB_PASSWORD}"
  },
  "auth": {
    "type": "jwt",
    "secret": "${JWT_SECRET}",
    "expiresIn": "7d"
  },
  "router": {
    "maxRetries": 3,
    "rateLimitCooldownMs": 60000
  }
}
```

**`mode` values:**
- `"rotate"` — use first healthy compute adapter; auto-promote on rate-limit (default)
- `"single"` — use only the first `enabled: true` adapter; no rotation
- `"data-only"` — skip compute layer; route all calls directly to data adapter

**`enabled: false`** removes a provider from the pool entirely. It won't be tried even as a fallback.

---

## Phase 0 — Contracts (no logic, no I/O)

**File:** `contracts.js`
**Exit criteria:** file parses with zero errors. No tests.

```js
/**
 * @typedef {'healthy' | 'rate_limited' | 'down'} ProviderState
 * @typedef {'rotate' | 'single' | 'data-only'} RouterMode
 *
 * @typedef {Object} BackendRequest
 * @property {string} path
 * @property {'GET'|'POST'|'PUT'|'PATCH'|'DELETE'} method
 * @property {Record<string,string>} [headers]
 * @property {unknown} [body]
 * @property {Record<string,string>} [params]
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
 * @typedef {Object} DataAdapter
 * @property {string} id
 * @property {string} name
 * @property {(req: BackendRequest) => Promise<BackendResponse>} invoke
 * @property {() => Promise<boolean>} healthCheck
 *
 * @typedef {Object} AuthCredentials
 * @property {string} [email]
 * @property {string} [password]
 * @property {string} [token]
 *
 * @typedef {Object} AuthUser
 * @property {string} id
 * @property {string} email
 * @property {Record<string,unknown>} [meta]
 *
 * @typedef {Object} AuthResult
 * @property {string} token
 * @property {AuthUser} user
 *
 * @typedef {Object} AuthAdapter
 * @property {string} id
 * @property {(creds: AuthCredentials) => Promise<AuthResult>} login
 * @property {(token: string) => Promise<AuthUser|null>} verify
 * @property {(token: string) => Promise<void>} logout
 * @property {(token: string) => Promise<AuthResult>} refresh
 *
 * @typedef {Object} RegistryEntry
 * @property {ComputeAdapter} adapter
 * @property {ProviderState} state
 * @property {number} failCount
 *
 * @typedef {Object} RouterConfig
 * @property {RouterMode} [mode]
 * @property {number} [maxRetries]
 * @property {number} [rateLimitCooldownMs]
 */
```

---

## Phase 1 — Core Router + Registry + Rotator (pure logic)

**Files:** `src/registry.js`, `src/router.js`, `src/rotator.js`
**Fake adapter:** `adapters/fake.js`
**Test file:** `tests/phase1/router.test.js`
**Exit criteria:** 28 passing tests

### `adapters/fake.js`
```js
export function makeFakeComputeAdapter({ id = 'fake', priority = 0, enabled = true, response = {}, failWith = null } = {}) {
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

### `src/registry.js`
- `createRegistry()` → `{ add, remove, get, list, setState, getState }`
- `list()` returns only `enabled: true` adapters, sorted by priority ascending

### `src/router.js`
- `createRouter(registry, dataAdapter, config)` → `{ call(request) }`
- `mode: 'rotate'` — picks first healthy compute adapter; rotates on `providerSignal`
- `mode: 'single'` — always uses first enabled adapter; throws if it fails (no rotation)
- `mode: 'data-only'` — skips registry; calls `dataAdapter.invoke(request)` directly

### `src/rotator.js`
- `createRotator(registry)` → `{ markLimited, markDown, markHealthy, nextHealthy }`

### Test cases (28)
```
Registry (8):
  add → list contains entry
  add disabled adapter → list excludes it
  remove → list no longer contains
  setState rate_limited → getState returns rate_limited
  list sorted by priority
  list only returns enabled adapters
  get unknown id → null
  add duplicate id → throws

Rotator (6):
  markLimited → state is rate_limited
  markDown → state is down
  markHealthy → state is healthy
  nextHealthy skips rate_limited
  nextHealthy skips down
  nextHealthy returns null when all unavailable

Router — rotate mode (8):
  calls priority-0 adapter first
  on rate_limited signal → rotates to next
  on down signal → rotates to next
  all adapters limited → throws ProviderExhaustedError
  maxRetries respected
  request passed through unchanged
  marks adapter rate_limited after signal

Router — single mode (3):
  uses first enabled adapter only
  does not rotate on rate_limited
  throws on failure (no fallback)

Router — data-only mode (3):
  bypasses compute registry
  calls dataAdapter.invoke directly
  returns dataAdapter response
```

---

## Phase 2 — Minimalist JWT Auth

**File:** `auth/jwt-adapter.js`
**Test file:** `tests/phase2/auth.test.js`
**Exit criteria:** 16 passing tests

```js
export function createJwtAuthAdapter({ secret, expiresIn = '7d' })
// Returns AuthAdapter
```

### Internals (no external JWT library — use Web Crypto API or `jose`)
- `login({ email, password })` → validates against data adapter's `/api/auth` path → signs JWT → returns `{ token, user }`
- `verify(token)` → validates signature + expiry → returns `AuthUser` or `null`
- `logout(token)` → no-op for stateless JWT (returns void)
- `refresh(token)` → verifies old token → issues new one with fresh expiry

### How it attaches to requests
The router checks `request.auth` (a token string). If present, the compute adapter injects `Authorization: Bearer <token>` into the upstream call. No auth logic in the router itself — auth is a decorator.

### PocketbaseAuthAdapter (`auth/pocketbase-auth-adapter.js`)
- Thin wrapper around PocketBase's `/api/admins/auth-with-password` and `/api/collections/users/auth-with-password`
- Delegates `verify` to PocketBase's `/api/collections/users/auth-refresh`
- Drop-in replacement for JwtAuthAdapter

### Test cases (16)
```
JWT adapter (10):
  login with valid creds → returns token + user
  login with bad creds → throws AuthError
  verify valid token → returns user
  verify expired token → returns null
  verify tampered token → returns null
  verify missing token → returns null
  logout → returns void (no throw)
  refresh valid token → returns new token
  refresh expired token → throws
  token contains user id and email

PocketbaseAuthAdapter (6):
  login delegates to PocketBase auth endpoint
  verify delegates to auth-refresh endpoint
  verify on 401 → returns null
  logout is no-op
  refresh delegates correctly
  network error → throws AuthError
```

---

## Phase 3 — PocketBase Data Adapter

**File:** `adapters/data/pocketbase.js`
**Test file:** `tests/phase3/pocketbase.test.js`
**Exit criteria:** 14 passing tests

```js
export function createPocketbaseDataAdapter({ url, email, password })
// Returns DataAdapter
```

### Capabilities
- CRUD on any collection (`/api/collections/{name}/records`)
- Translates HTTP 429 → `providerSignal: 'rate_limited'`
- Translates network error → `providerSignal: 'down'`
- `healthCheck()` pings `/api/health`
- Auto-reauth on 401

### Request path mapping
```
GET  /api/{collection}       → list records  (supports ?filter=, ?sort=, ?page=)
GET  /api/{collection}/{id}  → single record
POST /api/{collection}       → create
PATCH /api/{collection}/{id} → update
DELETE /api/{collection}/{id}→ delete
```

### Test cases (14)
```
healthCheck true on 200
healthCheck false on error
GET list maps correctly
GET single maps correctly
POST with body
PATCH with body
DELETE maps correctly
auth token attached after login
401 triggers re-auth once
429 → providerSignal: rate_limited
500 → providerSignal: down
network error → providerSignal: down
response data passed through
query params forwarded on GET
```

---

## Phase 4 — Cloudflare Workers Compute Adapter

**File:** `adapters/compute/cloudflare.js`
**Test file:** `tests/phase4/cloudflare.test.js`
**Exit criteria:** 10 passing tests

```js
export function createCloudflareAdapter({ workerUrl, apiToken, priority = 0, enabled = true })
```

- Proxies requests to deployed Worker URL
- `429` → `providerSignal: 'rate_limited'`
- Network error → `providerSignal: 'down'`
- `healthCheck()` pings `${workerUrl}/health`

---

## Phase 5 — Vercel + Netlify Compute Adapters

**Files:** `adapters/compute/vercel.js`, `adapters/compute/netlify.js`
**Exit criteria:** 8 tests each (16 total)

Both follow the same shape as CloudflareAdapter. Differences:
- **Vercel:** Bearer token auth; detect `X-RateLimit-Remaining: 0` header
- **Netlify:** `/.netlify/functions/{name}` path prefix; `x-ratelimit-remaining` header

---

## Phase 6 — Supabase Data Adapter

**File:** `adapters/data/supabase.js`
**Exit criteria:** 10 passing tests

Drop-in replacement for PocketbaseDataAdapter. Targets PostgREST API.
Path mapping: `/api/{table}` → `https://{project}.supabase.co/rest/v1/{table}`
Auth: `apikey` + `Authorization: Bearer` headers.

---

## Phase 7 — Config Loader

**File:** `src/config-loader.js`
**Test file:** `tests/phase7/config.test.js`
**Exit criteria:** 18 passing tests

```js
export async function loadConfig(pathOrObject)
// Returns { router, dataAdapter, authAdapter }
```

- Resolves `${ENV_VAR}` placeholders
- Validates required fields per type
- Respects `enabled: false` (skips adapter instantiation entirely)
- `mode: 'single'` — wires only the first enabled compute adapter
- `mode: 'data-only'` — skips compute adapters entirely
- Unknown type → throws with list of valid types

### Test cases (18)
```
parses valid config
resolves env vars
throws on missing required field
throws on unknown compute type
throws on unknown data type
throws on unknown auth type
enabled: false → adapter not in registry
mode: single → one compute adapter wired
mode: data-only → no compute adapters wired
mode: rotate → all enabled adapters wired
priority order preserved
router config (maxRetries etc) applied
auth adapter instantiated correctly
data adapter instantiated correctly
empty compute array + data-only mode → valid
missing auth block → no auth adapter (null)
config object accepted directly (not just path)
env var missing → throws with var name
```

---

## Phase 8 — CLI

**File:** `cli/index.js`
**Exit criteria:** manual smoke test

```bash
backendkit status               # table: all providers, state, health
backendkit call GET /api/users  # invoke through router, print JSON
backendkit check <id>           # run healthCheck on one provider
backendkit rotate               # manually promote to next healthy compute adapter
backendkit config validate      # validate backendkit.config.json
```

---

## What Never Changes (App Code)

```js
import { loadConfig } from 'backendkit/src/config-loader.js'

const { router, authAdapter } = await loadConfig('./backendkit.config.json')

// Login
const { token } = await authAdapter.login({ email: 'x@x.com', password: '...' })

// Authenticated call — router picks the best compute adapter automatically
const result = await router.call({
  method: 'GET',
  path: '/api/posts',
  auth: token
})
```

Swap providers: edit `backendkit.config.json`. Enable/disable: flip `"enabled"`. Single vs rotate: change `"mode"`. Zero app code changes.

---

## Session Entry Points

| Phase | Deliverable | Tests |
|-------|------------|-------|
| 0 | `contracts.js` | 0 |
| 1 | registry + router + rotator | 28 |
| 2 | JWT auth + PocketBase auth adapter | 16 |
| 3 | PocketBase data adapter | 14 |
| 4 | Cloudflare compute adapter | 10 |
| 5 | Vercel + Netlify compute adapters | 16 |
| 6 | Supabase data adapter | 10 |
| 7 | Config loader | 18 |
| 8 | CLI | manual |
