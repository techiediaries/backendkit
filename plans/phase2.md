# Phase 2 — DataRouter + SchemaRegistry

**Status:** COMPLETE — 24/24 tests passing

**Contracts first:** `contracts/data.js`
**Files:** `src/data-router.js`, `src/schema-registry.js`
**Fake:** `adapters/data/fake.js`
**Tests:** `tests/phase2/data-router.test.js`
**Exit criteria:** contracts parse + 24 passing tests

---

## `contracts/data.js`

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

---

## `adapters/data/fake.js`

```js
export function makeFakeDataAdapter({ id = 'fake-data', healthy = true, failWith = null, responses = {} } = {}) {
  return {
    id, name: `FakeData(${id})`,
    async query({ collection, action, id: recordId }) {
      if (failWith) return { status: 429, data: null, providerSignal: failWith }
      const key = `${collection}.${action}${recordId ? `.${recordId}` : ''}`
      return responses[key] ?? { status: 200, data: [] }
    },
    async healthCheck() { return healthy }
  }
}
```

---

## `src/schema-registry.js`

- `createSchemaRegistry(config, adapters)` → `{ resolve(collection, action) → Promise<DataAdapter[]> }`
- `strategy: 'primary'` → always returns `[defaultAdapter]`, no health gate
- `strategy: 'sharded'` → returns collection-specific provider; falls back to default; throws on init if unknown provider id
- `strategy: 'replicated'` → write: returns all adapters; read: returns first healthy (calls healthCheck)
- `strategy: 'read-fallback'` → read: tries primary, then secondaries in order; throws if all down; write: primary only

---

## `src/data-router.js`

- `createDataRouter(schemaRegistry)` → `{ query(dataQuery) }`
- Single target: delegates directly, returns response as-is
- Multiple targets (replicated write): `Promise.all`, returns first result

---

## Test cases (24)

```
SchemaRegistry — primary (3):
  all collections resolve to default provider
  unknown collection resolves to default
  healthCheck false on default → still returns it (no health gate on primary)

SchemaRegistry — sharded (4):
  mapped collection → correct provider
  unmapped collection → default provider
  multiple collections → correct providers each
  unknown provider id in schema → throws on init

SchemaRegistry — replicated (3):
  resolve returns all providers for write
  write dispatches to all adapters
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
