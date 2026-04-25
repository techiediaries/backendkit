# Phase 5 — Compute Adapters

**Status:** TODO

**No new contracts** — all adapters implement `ComputeAdapter` from `contracts/compute.js`
**Tests:** `tests/phase5/` (one file per adapter)
**Exit criteria:** 44 passing tests total (10 + 10 + 8 + 8 + 8)

All adapters share this shape: `{ id, name, priority, enabled, invoke(req), healthCheck() }`

Signal detection rules (consistent across all adapters):
- HTTP 429 → `providerSignal: 'rate_limited'`
- Network error / timeout → `providerSignal: 'down'`
- `X-RateLimit-Remaining: 0` header (Vercel) → `providerSignal: 'rate_limited'`

---

## 5a — Cloudflare Workers (`adapters/compute/cloudflare.js`) — 10 tests

```js
export function createCloudflareAdapter({ workerUrl, apiToken, priority, enabled })
```

- POSTs serialised `BackendRequest` to `${workerUrl}${request.path}`
- `Authorization: Bearer ${apiToken}` header
- `healthCheck()` → GET `${workerUrl}/_health`

---

## 5b — Vercel (`adapters/compute/vercel.js`) — 10 tests

```js
export function createVercelAdapter({ projectUrl, token, priority, enabled })
```

- POSTs to `${projectUrl}${request.path}`
- `Authorization: Bearer ${token}` header
- `X-RateLimit-Remaining: 0` response header → `providerSignal: 'rate_limited'`
- `healthCheck()` → GET `${projectUrl}/api/_health`

---

## 5c — Netlify (`adapters/compute/netlify.js`) — 8 tests

```js
export function createNetlifyAdapter({ siteUrl, token, priority, enabled })
```

- Function path prefix: `/.netlify/functions/`
- `Authorization: Bearer ${token}` header

---

## 5d — Supabase Edge Functions (`adapters/compute/supabase-edge.js`) — 8 tests

```js
export function createSupabaseEdgeAdapter({ projectUrl, anonKey, priority, enabled })
```

- Function path prefix: `/functions/v1/`
- `Authorization: Bearer ${anonKey}` header

---

## 5e — PocketBase compute (`adapters/compute/pocketbase.js`) — 8 tests

```js
export function createPocketbaseComputeAdapter({ url, priority, enabled })
```

- Proxies to PocketBase custom API routes (`/api/...`)
- Same rate-limit / down detection pattern

---

## Test cases (44)

```
Cloudflare (10):
  invoke sends request to workerUrl + path
  invoke sets Authorization: Bearer header
  200 response → returned as BackendResponse
  429 response → providerSignal: rate_limited
  network error → providerSignal: down
  request body serialised correctly
  request method passed through
  request headers merged
  healthCheck → GET /_health returns true
  healthCheck failure → returns false

Vercel (10):
  invoke sends request to projectUrl + path
  invoke sets Authorization: Bearer header
  200 response → returned as BackendResponse
  429 response → providerSignal: rate_limited
  X-RateLimit-Remaining: 0 → providerSignal: rate_limited
  network error → providerSignal: down
  request body serialised correctly
  request headers merged
  healthCheck → GET /api/_health returns true
  healthCheck failure → returns false

Netlify (8):
  invoke prefixes path with /.netlify/functions/
  invoke sets Authorization: Bearer header
  200 response returned correctly
  429 → providerSignal: rate_limited
  network error → providerSignal: down
  request body passed through
  healthCheck returns true
  healthCheck failure → returns false

Supabase Edge (8):
  invoke prefixes path with /functions/v1/
  invoke sets Authorization: Bearer anonKey
  200 response returned correctly
  429 → providerSignal: rate_limited
  network error → providerSignal: down
  request body passed through
  healthCheck returns true
  healthCheck failure → returns false

PocketBase compute (8):
  invoke sends request to url + /api/ + path
  200 response returned correctly
  429 → providerSignal: rate_limited
  network error → providerSignal: down
  request body passed through
  request method passed through
  healthCheck returns true
  healthCheck failure → returns false
```
