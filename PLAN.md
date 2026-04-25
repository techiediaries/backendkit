# BackendKit — Full Phase Plan (v3)

One interface. Rotatable compute. Intelligent multi-provider data layer. All providers equal.

---

## Architecture

```
Client
  └─ kit.call(request)
       │
       ├─ ComputeRouter  ◄── rotates on rate-limit, all providers equal
       │    ├─ VercelAdapter
       │    ├─ CloudflareAdapter
       │    ├─ NetlifyAdapter
       │    ├─ SupabaseEdgeFunctionAdapter
       │    └─ PocketBaseAdapter  (no special status — just another compute option)
       │
       └─ DataRouter  ◄── intelligent, invisible to compute layer
            ├─ SchemaRegistry  { collection → provider(s) }
            ├─ TursoAdapter        (SQLite, global, free — best default)
            ├─ SupabaseAdapter     (PostgreSQL + storage + auth)
            ├─ NeonAdapter         (PostgreSQL serverless)
            └─ PocketBaseAdapter   (self-hosted SQLite — also a data option)
```

**Compute providers** are stateless API runners. They rotate freely.
**Data providers** share data via the DataRouter. Compute providers call `kit.data.query()` — they never import a data adapter directly.
**The DataRouter** maps collections to providers, handles routing strategy, and is invisible to both the compute layer and app code.

---

## Why this works

Every compute provider calls the same DataRouter endpoint. The DataRouter decides which physical DB to use. From the compute provider's perspective: "I call `data.query({ collection: 'posts' })` and get rows." It doesn't know or care if that's Turso, Supabase, or Neon.

```
Vercel function ──────────────────────────────────────────────────┐
Cloudflare Worker ─────────────────────────────────────────────┐  │
Netlify function ──────────────────────────────────────────────┼──┤
                                                                ▼  ▼
                                              DataRouter.query({ collection: 'posts' })
                                                                │
                                              SchemaRegistry: posts → TursoAdapter
                                                                │
                                                            Turso DB
```

Rotate the compute layer: zero impact on data.
Swap a data provider: update config. Compute layer unaffected.

---

## Supabase — Both Layers

Supabase appears in both layers with different roles:

| Role | Adapter | What it does |
|---|---|---|
| Compute | `SupabaseEdgeFunctionAdapter` | Invokes deployed Edge Functions (`/functions/v1/{name}`) |
| Data | `SupabaseDataAdapter` | Queries via PostgREST (`/rest/v1/{table}`), Storage, and Auth APIs |

You can use Supabase for both, one, or neither — config controls it.

---

## DataRouter — Routing Strategies

Set per-collection or globally in config:

| Strategy | Behaviour |
|---|---|
| `"primary"` | One provider handles all collections (default) |
| `"sharded"` | Different collections on different providers (`posts` → Turso, `files` → Supabase) |
| `"replicated"` | Writes go to all providers; reads from the first healthy one |
| `"read-fallback"` | Reads try primary first; on failure, try secondary (no write replication) |

The compute layer calls `dataRouter.query(request)` — strategy is invisible.

---

## Config Design

```json
{
  "compute": {
    "mode": "rotate",
    "providers": [
      { "type": "cloudflare", "id": "cf",      "enabled": true,  "priority": 0, "workerUrl": "...", "apiToken": "${CF_TOKEN}" },
      { "type": "vercel",     "id": "vercel",  "enabled": true,  "priority": 1, "projectUrl": "...", "token": "${VERCEL_TOKEN}" },
      { "type": "netlify",    "id": "netlify", "enabled": false, "priority": 2, "siteUrl": "...",    "token": "${NETLIFY_TOKEN}" },
      { "type": "supabase-edge", "id": "sb-edge", "enabled": true, "priority": 3, "projectUrl": "...", "anonKey": "${SUPABASE_ANON_KEY}" },
      { "type": "pocketbase", "id": "pb",      "enabled": true,  "priority": 4, "url": "..." }
    ],
    "router": { "maxRetries": 3, "rateLimitCooldownMs": 60000 }
  },
  "data": {
    "strategy": "sharded",
    "providers": [
      { "type": "turso",     "id": "turso-main", "url": "${TURSO_URL}", "authToken": "${TURSO_TOKEN}" },
      { "type": "supabase",  "id": "sb-data",    "projectUrl": "...",   "anonKey": "${SUPABASE_ANON_KEY}" },
      { "type": "pocketbase","id": "pb-data",    "url": "...",          "email": "${PB_EMAIL}", "password": "${PB_PASSWORD}" }
    ],
    "schema": {
      "default": "turso-main",
      "collections": {
        "files":    "sb-data",
        "sessions": "turso-main",
        "posts":    "turso-main"
      }
    }
  },
  "auth": {
    "type": "jwt",
    "secret": "${JWT_SECRET}",
    "expiresIn": "7d"
  }
}
```

**Compute `mode` values:**
- `"rotate"` — first healthy, auto-promote on rate-limit
- `"single"` — first enabled only, throws on failure, no rotation
- `"data-only"` — no compute providers used; app calls DataRouter directly

**`enabled: false`** — completely excluded from pool, not even as fallback

---

## Reference App: Read Later

The first concrete implementation of BackendKit. Exercises every layer: compute rotation, DataRouter, push notifications. No auth — identity is the PWA instance.

### Instance Identity Pattern

Auth adapter is `null`. Identity is a UUID generated by the PWA on first load and stored in `localStorage`. Sent with every request as `X-Bk-Instance: <uuid>`. The server scopes all queries to that instanceId — no passwords, no accounts, no tokens to refresh.

```js
// PWA bootstrap (runs once)
let instanceId = localStorage.getItem('bk_instance')
if (!instanceId) {
  instanceId = crypto.randomUUID()
  localStorage.setItem('bk_instance', instanceId)
}

// Every API call
kit.call({ method: 'GET', path: '/api/bookmarks', headers: { 'X-Bk-Instance': instanceId } })
```

The instanceId IS the secret. Long random UUID — possession = access. Acceptable for a personal read-later tool.

### Collections

```
bookmarks
  id          string   (auto)
  instanceId  string   (from X-Bk-Instance header)
  url         string
  title       string
  description string   (optional — scraped or user-provided)
  image       string   (optional — og:image)
  tags        string[] (optional)
  remindAt    string   (ISO datetime, optional)
  reminded    boolean  (default false)
  savedAt     string   (ISO datetime, auto)

push_subscriptions
  id          string
  instanceId  string
  endpoint    string
  p256dh      string
  auth        string
  createdAt   string
```

### Endpoints

```
POST   /api/bookmarks              — save article
GET    /api/bookmarks              — list all for this instance
DELETE /api/bookmarks/:id          — remove
PATCH  /api/bookmarks/:id          — update (edit tags, set remindAt)

POST   /api/push/subscribe         — store push subscription for this instance
DELETE /api/push/subscribe         — remove push subscription
POST   /api/push/reminders         — cron endpoint: find due reminders, send pushes, mark reminded
```

All endpoints read `X-Bk-Instance` from the request header and use it as the `instanceId` filter on every DataRouter query. No endpoint is accessible without a valid-looking instanceId (UUID format validation only).

### Push Flow

```
1. PWA asks user permission → browser returns PushSubscription
2. PWA sends subscription to POST /api/push/subscribe
3. Compute adapter stores { instanceId, endpoint, p256dh, auth } in push_subscriptions collection
4. User sets remindAt on a bookmark
5. Cron fires POST /api/push/reminders every 15 minutes
6. Compute adapter queries: bookmarks WHERE remindAt <= now AND reminded = false
7. For each due bookmark: look up push_subscription by instanceId → send Web Push
8. Mark bookmark reminded = true
```

### Cron Setup (free, no account needed)

Cloudflare Workers free tier includes Cron Triggers. Add to `wrangler.toml`:
```toml
[triggers]
crons = ["*/15 * * * *"]
```

Or use `cron-job.org` (free, no limits) to POST to `/api/push/reminders` every 15 minutes.

### PushAdapter Contract

```js
/**
 * @typedef {Object} PushAdapter
 * @property {(instanceId: string, sub: PushSubscription) => Promise<void>} subscribe
 * @property {(instanceId: string) => Promise<void>} unsubscribe
 * @property {(instanceId: string, payload: PushPayload) => Promise<void>} send
 * @property {() => Promise<number>} sendDue  — returns count of pushes sent
 *
 * @typedef {Object} PushSubscription
 * @property {string} endpoint
 * @property {string} p256dh
 * @property {string} auth
 *
 * @typedef {Object} PushPayload
 * @property {string} title
 * @property {string} [body]
 * @property {string} [url]
 * @property {string} [icon]
 */
```

### What this validates in BackendKit

| Feature tested | How |
|---|---|
| Compute rotation | High bookmark-save traffic hits CF limit → Vercel takes over |
| DataRouter sharding | `bookmarks` on Turso, `push_subscriptions` on Supabase (or same provider) |
| Auth-less instanceId pattern | No AuthAdapter wired; identity via header |
| Push adapter | New adapter type not in core BackendKit — shows extensibility |
| Cron endpoint | Standard compute endpoint called by external scheduler |

### PWA Side (out of scope for BackendKit itself)

```
service-worker.js     — handles push events, shows notification
manifest.json         — installable PWA
bookmark.js           — article metadata scraping (og:title, og:image, og:description)
```

The PWA is a separate project. BackendKit only provides the API.

---

## Phase 1 — ComputeRouter + Registry + Rotator

**Contracts first:** `contracts/compute.js`
**Files:** `src/registry.js`, `src/router.js`, `src/rotator.js`
**Fake:** `adapters/compute/fake.js`
**Tests:** `tests/phase1/router.test.js`
**Exit criteria:** contracts parse + 28 passing tests

### `contracts/compute.js`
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

### `adapters/compute/fake.js`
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

### Test cases (28)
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

---

## Phase 2 — DataRouter + SchemaRegistry

**Contracts first:** `contracts/data.js`
**Files:** `src/data-router.js`, `src/schema-registry.js`
**Fake:** `adapters/data/fake.js`
**Tests:** `tests/phase2/data-router.test.js`
**Exit criteria:** contracts parse + 24 passing tests

### `contracts/data.js`
```js
/**
 * @typedef {'primary' | 'sharded' | 'replicated' | 'read-fallback'} DataStrategy
 *
 * @typedef {Object} DataQuery
 * @property {string} collection
 * @property {'list'|'get'|'create'|'update'|'delete'} action
 * @property {string} [id]
 * @property {unknown} [body]
 * @property {Record<string,string>} [filters]
 * @property {string} [sort]
 * @property {number} [page]
 * @property {number} [perPage]
 *
 * @typedef {Object} DataAdapter
 * @property {string} id
 * @property {string} name
 * @property {(query: DataQuery) => Promise<BackendResponse>} query
 * @property {() => Promise<boolean>} healthCheck
 *
 * @typedef {Object} DataRouterConfig
 * @property {DataStrategy} strategy
 * @property {string} defaultProviderId
 * @property {Record<string, string>} collections
 */
```

### `adapters/data/fake.js`
```js
export function makeFakeDataAdapter({ id = 'fake-data', responses = {} } = {}) {
  return {
    id, name: `FakeData(${id})`,
    async query({ collection, action, id: recordId }) {
      const key = `${collection}.${action}${recordId ? `.${recordId}` : ''}`
      return responses[key] ?? { status: 200, data: [] }
    },
    async healthCheck() { return true }
  }
}
```

### `src/schema-registry.js`
- `createSchemaRegistry(config)` → `{ resolve(collection) → DataAdapter }`
- `strategy: 'primary'` → always returns default provider
- `strategy: 'sharded'` → returns collection-specific provider; falls back to default
- `strategy: 'replicated'` → returns all providers (for writes) or first healthy (for reads)
- `strategy: 'read-fallback'` → returns primary; if down, returns first healthy secondary

### `src/data-router.js`
- `createDataRouter(schemaRegistry, adapters)` → `{ query(dataQuery) }`
- Delegates to adapter resolved by schema registry
- `replicated` strategy: write dispatches to all adapters, awaits all, returns first success
- `replicated` read: tries adapters in order, returns first success

### Test cases (24)
```
SchemaRegistry — primary (3):
  all collections resolve to default provider
  unknown collection resolves to default
  healthCheck false on default → still returns it (routing not health-check)

SchemaRegistry — sharded (4):
  mapped collection → correct provider
  unmapped collection → default provider
  multiple collections → correct providers each
  unknown provider id in schema → throws on init

SchemaRegistry — replicated (3):
  resolve returns all providers
  write dispatches to all
  read returns first healthy

SchemaRegistry — read-fallback (3):
  healthy primary → returns primary
  primary down → returns secondary
  all down → throws

DataRouter (11):
  query dispatched to resolved adapter
  list action passes filters/sort/page
  get action passes id
  create action passes body
  update action passes id + body
  delete action passes id
  response returned as-is
  replicated write → dispatched to all adapters
  replicated write → returns first success
  replicated read → first healthy adapter used
  sharded → different collections hit different adapters
```

---

## Phase 3 — JWT Auth

**Contracts first:** `contracts/auth.js`
**Files:** `auth/jwt-adapter.js`
**Tests:** `tests/phase3/auth.test.js`
**Exit criteria:** contracts parse + 12 passing tests

### `contracts/auth.js`
```js
/**
 * @typedef {Object} AuthCredentials
 * @property {string} [email]
 * @property {string} [password]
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
 */
```

Uses `jose` (zero-dep Web Crypto wrapper, works on Vercel/CF/Node/Deno).

```js
export function createJwtAuthAdapter({ secret, expiresIn = '7d', dataRouter })
// dataRouter used only for login credential validation (checks users collection)
```

- `login({ email, password })` → validates against `dataRouter.query({ collection: 'users', action: 'list', filters: { email } })` → signs JWT
- `verify(token)` → validates signature + expiry → returns `AuthUser | null`
- `logout(token)` → no-op (stateless JWT)
- `refresh(token)` → verify old → issue new

### Test cases (12)
```
login valid creds → token + user
login bad creds → throws AuthError
verify valid → returns user
verify expired → null
verify tampered → null
verify missing → null
logout → void, no throw
refresh valid → new token
refresh expired → throws
token payload contains id + email
token expiry respected
dataRouter called with correct query on login
```

---

## Phase 4 — Data Adapters

**Contracts first:** `contracts/push.js` (new type introduced this phase for the reference app)
**Note:** `DataAdapter` already defined in `contracts/data.js` — adapters implement that, no new compute contracts needed.

### `contracts/push.js`
```js
/**
 * @typedef {Object} PushSubscription
 * @property {string} endpoint
 * @property {string} p256dh
 * @property {string} auth
 *
 * @typedef {Object} PushPayload
 * @property {string} title
 * @property {string} [body]
 * @property {string} [url]
 * @property {string} [icon]
 *
 * @typedef {Object} PushAdapter
 * @property {(instanceId: string, sub: PushSubscription) => Promise<void>} subscribe
 * @property {(instanceId: string) => Promise<void>} unsubscribe
 * @property {(instanceId: string, payload: PushPayload) => Promise<void>} send
 * @property {() => Promise<number>} sendDue
 */
```

### 4a — Turso (`adapters/data/turso.js`)
**Exit criteria:** 12 tests

```js
export function createTursoAdapter({ url, authToken })
```
- Uses `@libsql/client` (Turso's official JS client)
- Maps `DataQuery` → SQL: list → `SELECT`, get → `SELECT WHERE id=`, create → `INSERT`, update → `UPDATE`, delete → `DELETE`
- `filters` → `WHERE` clauses (safe parameterised)
- `429` or quota error → `providerSignal: 'rate_limited'`
- Network error → `providerSignal: 'down'`
- `healthCheck()` runs `SELECT 1`

### 4b — Supabase Data (`adapters/data/supabase.js`)
**Exit criteria:** 12 tests

```js
export function createSupabaseDataAdapter({ projectUrl, anonKey, serviceKey })
```
- Uses PostgREST REST API: `GET /rest/v1/{table}`, `POST`, `PATCH`, `DELETE`
- Headers: `apikey: ${anonKey}`, `Authorization: Bearer ${serviceKey}`
- `PostgREST` filters: `?column=eq.value` syntax from `DataQuery.filters`
- Supabase Storage: `files` collection → Storage API (`/storage/v1/object/...`)
- `429` → `providerSignal: 'rate_limited'`

### 4c — PocketBase Data (`adapters/data/pocketbase.js`)
**Exit criteria:** 12 tests

```js
export function createPocketbaseDataAdapter({ url, email, password })
```
- `/api/collections/{collection}/records`
- Auto-reauth on 401
- `429` → `providerSignal: 'rate_limited'`

### 4d — Neon (`adapters/data/neon.js`)
**Exit criteria:** 8 tests

```js
export function createNeonAdapter({ connectionString })
```
- Uses `@neondatabase/serverless` (HTTP-mode PostgreSQL, works on edge runtimes)
- Same SQL mapping as Turso adapter

---

## Phase 5 — Compute Adapters

**No new contracts.** `ComputeAdapter` already defined in `contracts/compute.js` — all adapters implement that interface.

All follow identical shape: `{ id, name, priority, enabled, invoke(req), healthCheck() }`.

### 5a — Cloudflare Workers (`adapters/compute/cloudflare.js`) — 10 tests
```js
export function createCloudflareAdapter({ workerUrl, apiToken, priority, enabled })
```
- `429` → `providerSignal: 'rate_limited'`
- Pings `${workerUrl}/_health`

### 5b — Vercel (`adapters/compute/vercel.js`) — 10 tests
```js
export function createVercelAdapter({ projectUrl, token, priority, enabled })
```
- `X-RateLimit-Remaining: 0` → `providerSignal: 'rate_limited'`
- Pings `${projectUrl}/api/_health`

### 5c — Netlify (`adapters/compute/netlify.js`) — 8 tests
```js
export function createNetlifyAdapter({ siteUrl, token, priority, enabled })
```
- Function path prefix: `/.netlify/functions/`

### 5d — Supabase Edge Functions (`adapters/compute/supabase-edge.js`) — 8 tests
```js
export function createSupabaseEdgeAdapter({ projectUrl, anonKey, priority, enabled })
```
- Function path prefix: `/functions/v1/`
- Auth: `Authorization: Bearer ${anonKey}`

### 5e — PocketBase compute (`adapters/compute/pocketbase.js`) — 8 tests
```js
export function createPocketbaseComputeAdapter({ url, priority, enabled })
```
- Proxies to PocketBase's custom API routes (`/api/...`)
- Same rate-limit / down detection pattern

---

## Phase 6 — Config Loader

**Contracts first:** `contracts/config.js`
**File:** `src/config-loader.js`
**Tests:** `tests/phase6/config.test.js`

### `contracts/config.js`
```js
/**
 * @typedef {Object} ComputeProviderConfig
 * @property {string} type
 * @property {string} id
 * @property {boolean} enabled
 * @property {number} priority
 * @property {Record<string,string>} [options]
 *
 * @typedef {Object} DataProviderConfig
 * @property {string} type
 * @property {string} id
 * @property {Record<string,string>} [options]
 *
 * @typedef {Object} BackendKitConfig
 * @property {{ mode: ComputeMode, providers: ComputeProviderConfig[], router: ComputeRouterConfig }} compute
 * @property {{ strategy: DataStrategy, providers: DataProviderConfig[], schema: { default: string, collections: Record<string,string> } }} data
 * @property {{ type: string, secret: string, expiresIn: string } | null} [auth]
 */
```
**Exit criteria:** 20 passing tests

```js
export async function loadConfig(pathOrObject)
// Returns { computeRouter, dataRouter, authAdapter }
```

- Resolves `${ENV_VAR}` placeholders from `process.env`
- `enabled: false` → adapter not instantiated at all
- Validates required fields per `type`; unknown type throws with valid-types list
- Wires `dataRouter` into `authAdapter` (auth uses data layer for user lookup)
- `compute.mode: 'data-only'` → computeRouter is null; only dataRouter + authAdapter returned

### Test cases (20)
```
parses valid config
resolves env vars
missing env var → throws with var name
enabled: false → adapter absent from registry
mode: single → one compute adapter
mode: data-only → computeRouter is null
mode: rotate → all enabled adapters wired
unknown compute type → throws
unknown data type → throws
unknown auth type → throws
schema registry wired with correct strategy
sharded schema maps collections correctly
replicated strategy instantiated correctly
auth adapter receives dataRouter reference
priority order preserved
multiple data providers instantiated
missing auth block → authAdapter is null
data strategy: primary → single provider
config object (not path) accepted
malformed JSON → throws with path
```

---

## Phase 7 — CLI

**File:** `cli/index.js`
**Exit criteria:** manual smoke tests

```bash
backendkit status                   # all compute providers + data providers: state, health
backendkit call GET /api/posts      # invoke through compute router, print JSON
backendkit data list posts          # query DataRouter directly (bypasses compute)
backendkit check compute <id>       # healthCheck on one compute provider
backendkit check data <id>          # healthCheck on one data provider
backendkit rotate                   # manually promote to next healthy compute provider
backendkit config validate          # validate backendkit.config.json
```

Status output:
```
COMPUTE
Provider          Priority  State          Health
──────────────── ─────────  ─────────────  ──────
cf                0         healthy        ✓
vercel            1         rate_limited   ✗  (cooldown: 42s)
netlify           2         disabled       —
sb-edge           3         healthy        ✓

DATA (strategy: sharded)
Provider          Collections            Health
──────────────── ──────────────────────  ──────
turso-main        posts, sessions, *     ✓
sb-data           files                  ✓
```

---

## App Code (never changes)

```js
import { loadConfig } from 'backendkit/src/config-loader.js'

const { computeRouter, dataRouter, authAdapter } = await loadConfig('./backendkit.config.json')

// Auth
const { token } = await authAdapter.login({ email: 'x@x.com', password: '...' })

// API call — goes through best available compute provider
const result = await computeRouter.call({ method: 'GET', path: '/api/posts', auth: token })

// Direct data query — bypasses compute, hits DataRouter
const posts = await dataRouter.query({ collection: 'posts', action: 'list', filters: { published: 'true' } })
```

Swap a compute provider: edit config. Rotate manually: `backendkit rotate`. Change data strategy: edit config. Zero app code changes.

---

## Session Entry Points

Each session opens by writing the contracts file first, then implements against it.

| Phase | Contracts file | Deliverable | Tests |
|-------|---------------|------------|-------|
| 1 | `contracts/compute.js` | ComputeRouter + Registry + Rotator | 28 |
| 2 | `contracts/data.js` | DataRouter + SchemaRegistry | 24 |
| 3 | `contracts/auth.js` | JWT Auth adapter | 12 |
| 4 | `contracts/push.js` | Data adapters: Turso, Supabase, PocketBase, Neon | 44 |
| 5 | _(none — implements Phase 1 contracts)_ | Compute adapters: CF, Vercel, Netlify, SB Edge, PB | 44 |
| 6 | `contracts/config.js` | Config loader | 20 |
| 7 | _(none)_ | CLI | manual |
