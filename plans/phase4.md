# Phase 4 — Data Adapters

**Status:** TODO

**Contracts first:** `contracts/push.js` (new type introduced this phase)
**Note:** `DataAdapter` interface already defined in `contracts/data.js` — adapters implement that.
**Tests:** `tests/phase4/` (one file per adapter)
**Exit criteria:** 44 passing tests total (12 + 12 + 12 + 8)

---

## `contracts/push.js`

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

---

## 4a — Turso (`adapters/data/turso.js`) — 12 tests

```js
export function createTursoAdapter({ url, authToken })
```

- Uses `@libsql/client`
- Maps `DataQuery` → SQL: list → `SELECT`, get → `SELECT WHERE id=`, create → `INSERT`, update → `UPDATE`, delete → `DELETE`
- `filters` → parameterised `WHERE` clauses
- `429` / quota error → `providerSignal: 'rate_limited'`
- Network error → `providerSignal: 'down'`
- `healthCheck()` runs `SELECT 1`

---

## 4b — Supabase Data (`adapters/data/supabase.js`) — 12 tests

```js
export function createSupabaseDataAdapter({ projectUrl, anonKey, serviceKey })
```

- Uses PostgREST REST API: `GET /rest/v1/{table}`, `POST`, `PATCH`, `DELETE`
- Headers: `apikey: ${anonKey}`, `Authorization: Bearer ${serviceKey}`
- PostgREST filters: `?column=eq.value` from `DataQuery.filters`
- `files` collection → Storage API (`/storage/v1/object/...`)
- `429` → `providerSignal: 'rate_limited'`

---

## 4c — PocketBase Data (`adapters/data/pocketbase.js`) — 12 tests

```js
export function createPocketbaseDataAdapter({ url, email, password })
```

- `/api/collections/{collection}/records`
- Auto-reauth on 401
- `429` → `providerSignal: 'rate_limited'`

---

## 4d — Neon (`adapters/data/neon.js`) — 8 tests

```js
export function createNeonAdapter({ connectionString })
```

- Uses `@neondatabase/serverless` (HTTP-mode PostgreSQL, works on edge runtimes)
- Same SQL mapping as Turso adapter

---

## Test cases (44)

```
Turso (12):
  list → SELECT query built correctly
  list with filters → WHERE clause parameterised
  list with sort/page/perPage → ORDER BY + LIMIT + OFFSET
  get → SELECT WHERE id=?
  create → INSERT returns new record
  update → UPDATE WHERE id=?
  delete → DELETE WHERE id=?
  network error → providerSignal: down
  quota/429 error → providerSignal: rate_limited
  healthCheck → SELECT 1 returns true
  healthCheck fails → returns false
  response shape matches BackendResponse

Supabase (12):
  list → GET /rest/v1/{table}
  list with filters → query string built correctly
  get → GET /rest/v1/{table}?id=eq.{id}
  create → POST /rest/v1/{table}
  update → PATCH /rest/v1/{table}?id=eq.{id}
  delete → DELETE /rest/v1/{table}?id=eq.{id}
  files collection → Storage API path used
  429 response → providerSignal: rate_limited
  network error → providerSignal: down
  apikey + Authorization headers sent
  healthCheck → GET /rest/v1/ returns true
  response shape matches BackendResponse

PocketBase (12):
  list → GET /api/collections/{collection}/records
  list with filters → filter param built
  get → GET /api/collections/{collection}/records/{id}
  create → POST /api/collections/{collection}/records
  update → PATCH /api/collections/{collection}/records/{id}
  delete → DELETE /api/collections/{collection}/records/{id}
  401 → re-authenticates and retries
  429 → providerSignal: rate_limited
  network error → providerSignal: down
  healthCheck returns true on success
  healthCheck returns false on network error
  response shape matches BackendResponse

Neon (8):
  list → SELECT built correctly
  get → SELECT WHERE id=?
  create → INSERT returns new record
  update → UPDATE WHERE id=?
  delete → DELETE WHERE id=?
  network error → providerSignal: down
  healthCheck → SELECT 1 returns true
  response shape matches BackendResponse
```
