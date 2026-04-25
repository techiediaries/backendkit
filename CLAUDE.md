# BackendKit — Project Instructions

Read `memory.md` for current phase status and next entry point. Read `plans/phase<N>.md` for the current phase spec only — never read PLAN.md (it's a summary index only).

---

## What this project is

Provider-agnostic backend kit. Two independent routing layers:

**Compute layer** — rotatable. All providers equal. On rate-limit, promotes next healthy one.
Providers: Cloudflare Workers, Vercel, Netlify, Supabase Edge Functions, PocketBase.

**Data layer** — intelligent multi-provider routing. A DataRouter + SchemaRegistry maps
collections to providers behind the scenes. Compute layer never imports a data adapter.
Providers: Turso (default), Supabase, PocketBase, Neon.

**Auth** — JWT default, optional, wired to DataRouter for user lookup.

Reference implementation: a read-later bookmarking API. No auth — identity is a UUID
instanceId sent as `X-Bk-Instance` header (generated once by the PWA, stored in localStorage).

---

## Build methodology — follow exactly

- Each phase session opens by writing `contracts/<phase>.js` first
- Implement only against the interfaces defined in that contracts file
- Every adapter type has a `fake.js` — null implementation with configurable behaviour
- Each phase has an exact test count as exit criteria — **all tests must pass before moving to the next phase**
- Phases are self-contained — this CLAUDE.md + `memory.md` + `plans/phase<N>.md` is everything needed to start a phase cold (never read the full PLAN.md)
- **Never start a new phase until `npm test` shows all previous phase tests passing**

---

## Tech stack

- ESM throughout (`"type": "module"` in package.json)
- JSDoc `@typedef` for types — no TypeScript
- Vitest for tests (`npm test` runs all)
- No build step — pure Node.js ESM

---

## File layout

```
contracts/          — one file per phase (compute.js, data.js, auth.js, push.js, config.js)
src/                — router.js, registry.js, rotator.js, data-router.js, schema-registry.js, config-loader.js
adapters/
  compute/          — cloudflare.js, vercel.js, netlify.js, supabase-edge.js, pocketbase.js, fake.js
  data/             — turso.js, supabase.js, pocketbase.js, neon.js, fake.js
auth/               — jwt-adapter.js
cli/                — index.js
tests/
  phase1/           — router.test.js
  phase2/           — data-router.test.js
  ...
```

---

## Commit messages — tutorial grade

Every commit must include:
- A `## What was built` section listing every file and what it does
- A `## Design decisions` section explaining non-obvious choices
- A `## Phase exit criteria` line showing test count

This repo will be used to write a tutorial. The git log is the tutorial source material.
A commit message that only says "add registry" is not acceptable.

---

## Key design decisions (don't re-debate these)

- PocketBase is just another provider — no special status, no privileges
- `enabled: false` in config means the adapter is never instantiated
- Router modes: `rotate` (default), `single` (no fallback), `data-only` (skip compute)
- DataRouter strategies: `primary`, `sharded`, `replicated`, `read-fallback`
- `ProviderExhaustedError` is a named class so callers can `instanceof`-check it
- `maxRetries` counts rotation attempts, not total calls
- Disabled adapters are excluded at `list()` time — lets you re-enable at runtime
- Supabase appears in both layers: Edge Functions (compute) + PostgREST (data)
- Turso is the recommended default data provider (never pauses, 1B reads/month free)
- Auth adapter is optional — `null` when not configured (read-later app uses instanceId instead)

---

## Do not

- Add a single top-level `contracts.js` — contracts are per-phase in `contracts/`
- Import a concrete adapter in app code — only `config-loader.js` does that
- Add TypeScript — JSDoc only
- Skip the fake adapter step — every phase needs one before tests
