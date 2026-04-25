# Phase 6 — Config Loader

**Status:** TODO

**Contracts first:** `contracts/config.js`
**Files:** `src/config-loader.js`
**Tests:** `tests/phase6/config.test.js`
**Exit criteria:** contracts parse + 20 passing tests

---

## `contracts/config.js`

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

---

## `src/config-loader.js`

```js
export async function loadConfig(pathOrObject)
// Returns { computeRouter, dataRouter, authAdapter }
```

- Accepts file path (string) or plain object
- Resolves `${ENV_VAR}` placeholders from `process.env`
- `enabled: false` → adapter not instantiated at all
- Validates required fields per `type`; unknown type throws with valid-types list
- Wires `dataRouter` into `authAdapter` (auth uses data layer for user lookup)
- `compute.mode: 'data-only'` → computeRouter is null
- `missing auth block` → authAdapter is null

---

## Sample config (`backendkit.config.json`)

```json
{
  "compute": {
    "mode": "rotate",
    "providers": [
      { "type": "cloudflare", "id": "cf",     "enabled": true,  "priority": 0, "workerUrl": "...", "apiToken": "${CF_TOKEN}" },
      { "type": "vercel",     "id": "vercel", "enabled": true,  "priority": 1, "projectUrl": "...", "token": "${VERCEL_TOKEN}" },
      { "type": "netlify",    "id": "netlify","enabled": false, "priority": 2, "siteUrl": "...",    "token": "${NETLIFY_TOKEN}" }
    ],
    "router": { "maxRetries": 3 }
  },
  "data": {
    "strategy": "sharded",
    "providers": [
      { "type": "turso",    "id": "turso-main", "url": "${TURSO_URL}", "authToken": "${TURSO_TOKEN}" },
      { "type": "supabase", "id": "sb-data",    "projectUrl": "...",   "anonKey": "${SUPABASE_ANON_KEY}" }
    ],
    "schema": { "default": "turso-main", "collections": { "files": "sb-data" } }
  },
  "auth": { "type": "jwt", "secret": "${JWT_SECRET}", "expiresIn": "7d" }
}
```

---

## Test cases (20)

```
parses valid config object
parses valid config from file path
resolves ${ENV_VAR} placeholders from process.env
missing env var → throws with var name in message
enabled: false → adapter absent from registry
mode: single → one compute adapter wired
mode: data-only → computeRouter is null
mode: rotate → all enabled adapters wired
unknown compute type → throws with valid-types list
unknown data type → throws with valid-types list
unknown auth type → throws with valid-types list
schema registry wired with correct strategy
sharded schema maps collections correctly
replicated strategy instantiated correctly
auth adapter receives dataRouter reference
priority order preserved in registry
multiple data providers instantiated
missing auth block → authAdapter is null
data strategy: primary → single provider
malformed JSON → throws with file path in message
```
