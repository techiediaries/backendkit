# Phase 4 — Data Adapters

## Problem

Each data provider speaks a completely different protocol:
- Turso: proprietary JSON pipeline API over HTTP (`/v2/pipeline`)
- Supabase: PostgREST REST API with its own filter syntax (`?col=eq.val`)
- PocketBase: its own REST API with JWT auth and auto-reauth on 401
- Neon: standard PostgreSQL but over HTTP via their serverless driver

All four must look identical from the outside: `adapter.query(dataQuery)` → `BackendResponse`. The DataRouter doesn't know or care which one it's talking to.

The added constraint: no native database drivers. All four providers must work on edge runtimes (Cloudflare Workers, Supabase Edge) that have no TCP connections and no Node.js `net` module. Everything must go over `fetch`.

## Approaches considered

**Use official SDKs (`@libsql/client`, `@neondatabase/serverless`)**
Considered and rejected. `@libsql/client` adds a dependency that has its own release cycle and potential compatibility issues on edge runtimes. `@neondatabase/serverless` is actually an HTTP wrapper itself — using it would add a package to do what `fetch` already does.

Both providers expose clean HTTP APIs. Speaking those APIs directly keeps the dependency count at zero and makes the adapter code readable — you can see exactly what HTTP request is being made without digging into SDK internals.

**One generic SQL adapter with provider config**
Rejected. Each provider has enough differences in filter syntax, auth, response shape, and error codes that a unified adapter would be a tangle of conditionals. Separate adapter files with the same interface is cleaner.

## What was built

**Turso** — POST to `/v2/pipeline` with a `requests` array containing SQL + args. Uses `?` placeholders (SQLite style). Args are typed objects: `{ type: 'text', value: '...' }`. 429 → `rate_limited`, network throw → `down`. `healthCheck()` runs `SELECT 1`.

**Supabase** — REST calls to `/rest/v1/{table}`. Filters become query string params: `?col=eq.val`. `apikey` and `Authorization: Bearer` headers on every request. Special case: `files` collection routes to `/storage/v1/object/` (Supabase Storage). `Prefer: return=representation` header makes POST/PATCH return the created/updated record.

**PocketBase** — `/api/collections/{collection}/records` CRUD. Auth is per-instance: the adapter stores a JWT token in closure scope and calls `/api/admins/auth-with-password` on first use (lazy) or when a 401 is returned. Reauth is bounded to one retry to prevent infinite loops.

**Neon** — POST to `https://{host}/sql` with `{ query, params }`. Uses `$1/$2` PostgreSQL placeholders. Credentials derived from the connection string at construction time. Basic Auth header. `healthCheck()` runs `SELECT 1`.

All four: same `DataAdapter` interface, same `providerSignal` response shape, all tested via `vi.stubGlobal('fetch')` — no real network calls.

## Mistakes and corrections

**PocketBase reauth loop risk**
First draft called `authenticate()` inside every `request()` call that returned 401. This would infinite loop if the credentials were wrong (authenticate → 401 on first real request → authenticate → ...). Fixed with a `retry` boolean parameter: `request(method, path, body, retry = true)`. If the retried call also fails, it returns `providerSignal: 'down'` instead of recursing.

**Supabase `files` collection routing**
The files collection check (`if collection === 'files'`) looks like a magic string and it is. The alternative was a config option like `storageCollections: ['files']`. Kept as a string match for now — it's the standard PocketBase/Supabase convention and adding config for it at this stage would be premature. It can be made configurable in a future phase.

**Neon connection string parsing**
The connection string parser uses a regex to extract host and credentials. This is fragile for edge cases (special characters in passwords, IPv6 addresses). Acceptable for now because Neon connection strings follow a strict format. A production implementation would use the `URL` class properly.

## Reader prerequisites

- Phase 2 complete (DataAdapter interface, DataQuery shape)
- Basic SQL: SELECT, INSERT, UPDATE, DELETE, WHERE clauses
- How REST APIs work (HTTP methods, URL path conventions, query strings)
- What parameterised queries are and why they prevent SQL injection
- How HTTP Basic Auth works (base64-encoded `user:pass` in Authorization header)
