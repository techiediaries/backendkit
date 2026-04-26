# Phase 2 — DataRouter + SchemaRegistry

## Problem

The compute layer can rotate freely because compute providers are stateless. Data providers can't rotate the same way — if you write a bookmark to Turso and the next read goes to Supabase, the data isn't there.

The data layer needs a different kind of intelligence: not "which provider is healthy right now" but "which provider owns this collection." A `posts` table lives in Turso. A `files` collection lives in Supabase Storage. A `sessions` table might be replicated across both for resilience. The routing decision is based on *what you're querying*, not *who's available*.

The compute layer must never know any of this. It calls `dataRouter.query({ collection: 'posts', action: 'list' })` and gets rows back. The DataRouter is invisible.

## Approaches considered

**Single global data provider**
The simplest option — one DB, everything goes there. Still useful (`strategy: 'primary'`), but doesn't address the goal of multi-provider resilience or collection-specific routing.

**Hardcoded collection-to-provider mapping in app code**
Rejected. Putting `if collection === 'files' use supabase` logic in app code defeats the whole abstraction. Config should own that mapping, not business logic.

**SchemaRegistry as a pure lookup table + DataRouter as the dispatcher (chosen)**
`SchemaRegistry` maps `(collection, action)` → `DataAdapter[]`. It owns the routing strategy. `DataRouter` just calls `schemaRegistry.resolve()` and dispatches the query. Clean separation: registry owns routing policy, router owns execution.

**Four strategies, not one**
`primary` — always use the default provider. Zero complexity.
`sharded` — each collection has a designated provider. Good for separating concerns (media to Supabase Storage, structured data to Turso).
`replicated` — writes go to all providers, reads from first healthy. Good for resilience.
`read-fallback` — reads try primary first, fall back on failure. Cheaper than full replication (no write overhead) while still providing read resilience.

## What was built

`SchemaRegistry` — takes a config object and an array of adapters. `resolve(collection, action)` returns `Promise<DataAdapter[]>` — always an array. Single-provider strategies return `[adapter]`. Replicated write returns all adapters. `resolve` is async because `replicated` and `read-fallback` call `healthCheck()` at resolve time to pick the right adapter.

`DataRouter` — `createDataRouter(schemaRegistry)`. `query(dataQuery)` calls `resolve`, then either delegates to a single adapter or `Promise.all`s across all (replicated write). Returns the first result.

`FakeDataAdapter` — adds a `healthy` flag (controls `healthCheck()`) and `failWith` flag on top of the basic response map. The `healthy` flag is essential for testing `replicated` read and `read-fallback` paths without mocking health infrastructure.

## Mistakes and corrections

**Fake adapter response key format**
The fake adapter keys responses by `collection.action[.id]` — e.g. `posts.list` or `posts.get.1`. One test used `'posts.get'` as the key but queried with `action: 'get', id: '1'`, so the actual key was `posts.get.1`. The fake returned the default empty response instead of the configured one. Fixed by changing the test to use `action: 'list'` (no id) so the key format matched.

**Lesson:** When a fake adapter has a keying scheme, tests must know that scheme precisely. Document it in the fake's file comment.

**`resolve()` must be async**
Initial design had `resolve()` as synchronous. Broke immediately when implementing `replicated` read — it needs to `await adapter.healthCheck()` to decide which adapter to return. Changed to `async resolve()` throughout. This propagated to `DataRouter.query()` which was already async, so no cascade.

**`primary` strategy must NOT check health**
First draft of `primary` called `healthCheck()` and returned null if the provider was down. Changed: `primary`'s contract is "always use this provider, no questions asked." If you want health-gated fallback, use `read-fallback`. Mixing health-checking into `primary` creates silent failures — the query just disappears with no error.

**Sharded schema validates at init, not at resolve time**
First considered lazy validation — throw when a collection is queried with an unknown provider id. Changed to validate the entire `collections` map at `createSchemaRegistry()` time. An unknown provider id in the schema is always a config bug, and config bugs should surface at startup, not mid-request.

## Reader prerequisites

- Phase 1 complete (understand Registry/Router patterns)
- What a database "collection" or "table" is
- Basic understanding of replication vs sharding concepts
- Why `Promise.all` is used for concurrent writes vs sequential
