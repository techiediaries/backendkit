# Phase 8 — Bookmarks Reference App + Pagination

## Problem

BackendKit had no concrete example of how an app uses it. Without a reference implementation, the tutorials would have to explain the library in the abstract. A real app also exposed a gap: the data adapters returned `{ status, data }` but no pagination metadata — fine for tests, not enough for a production list endpoint where the client needs `total` and `pages` to render pagination controls.

## Approaches considered

**Separate server (Hono, Express, etc.)**
Rejected. The user explicitly doesn't want a separate HTTP server. BackendKit provides `dataRouter.query()` — that IS the API call. The bookmarks module is just functions that wrap those calls. Whatever calls those functions (a Supabase Edge Function, a script, a Deno server) is out of scope.

**Single JSON config with ${ENV_VAR} placeholders**
Rejected. `resolveAll()` throws if a `${VAR}` placeholder is present and the env var is unset. A single config can't cover both "Supabase configured" and "Supabase not configured" states — it would always throw for whichever branch isn't active.

**Dynamic JS config via `buildConfig()`**
Chosen. Constructs the config object in JavaScript based on `process.env.SUPABASE_URL`. If set: Supabase primary + PocketBase read-fallback. If not: PocketBase only. No env var placeholders — values go directly into the object. `loadConfig()` still works because it accepts a plain object.

**Including `meta` inside `data` (e.g. `data: { items, meta }`)** 
Rejected. Would break callers that expect `data` to be the array (e.g. `res.data.map(…)`). Adding `meta` as a sibling field to `data` is backwards-compatible — existing code that ignores `meta` continues to work.

**COUNT query in a separate SQL request (Turso, Neon)**
Not implemented. Turso and Neon use raw SQL; a count query requires a second round-trip and a schema-aware `COUNT(*)` statement. Deferred: SQL adapters can return accurate totals in a future phase. For now they fall back to `data.length`.

## What was built

**`adapters/data/supabase.js`** — Fixed URL-building bug in `list` (was producing `?&limit=20` when no filters), added `Prefer: count=exact` header to list requests, parses `Content-Range: 0-19/42` response header to extract total count, returns `meta: { total, page, perPage, pages }`.

**`adapters/data/pocketbase.js`** — Fixed URL-building bug in `list` (was producing `&sort=...?page=1` when no filters but sort was set), rewrote query string construction to use parts array, extracts `totalItems` and `totalPages` from PocketBase's native response, returns `meta: { total, page, perPage, pages }`.

**`contracts/compute.js`** — Added `PaginationMeta` typedef and optional `meta` field to `BackendResponse`.

**`tests/phase4/data-adapters.test.js`** — Updated `ok()` mock to include `headers: { get: () => null }`, added `okWithRange()` helper that sets `Content-Range`, added 5 new tests covering meta on Supabase and PocketBase list responses.

**`demo/backendkit.config.js`** — Exports `buildConfig()` which inspects `process.env.SUPABASE_URL` at call time and returns either a Supabase-primary config or a PocketBase-only config. No env var placeholders.

**`demo/bookmarks.js`** — Five exported functions: `listBookmarks`, `getBookmark`, `createBookmark`, `updateBookmark`, `deleteBookmark`. All call `dataRouter.query()`. No provider-specific code. `listBookmarks` normalises the paginated response into `{ data, meta: { total, page, limit, pages } }` regardless of which adapter returns it.

**`demo/db/schema.sql`** — Production-ready Supabase schema: UUID primary key, GIN index on tags array, `updated_at` trigger, RLS enabled with a permissive policy for service key access (ready to restrict to JWT claims later).

**`demo/db/pb-schema.json`** — PocketBase collection definition: import via Admin UI → Collections → Import. Covers the same fields as the SQL schema using PocketBase's field types.

**`demo/.env.example`** — Documents which env vars unlock Supabase mode.

## Mistakes and corrections

**`headers` renamed to `baseHeaders` in Supabase adapter — `healthCheck` missed**
When refactoring `request()` to accept extra headers, I renamed the shared headers object from `headers` to `baseHeaders` to avoid collision with the parameter. The `healthCheck` method used `headers` directly (not via `request()`) and was missed. Caught immediately by the failing test. Fix: one-line rename.

**Lesson:** when renaming a variable in a closure, search all uses within the closure, not just the scope you're editing.

## Reader prerequisites

- All previous phases
- How PostgREST handles pagination: `limit` + `offset` query params, `Content-Range` response header when `Prefer: count=exact` is sent
- How PocketBase returns list metadata: `{ items, totalItems, totalPages, page, perPage }` envelope
- Why `read-fallback` strategy: Supabase is tried first; if it throws (down or unconfigured), PocketBase answers. The app never knows which one responded.
