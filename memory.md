# BackendKit — Project Memory

## What it is
Provider-agnostic backend kit with two independent routing layers:

**Compute layer** (rotatable): Cloudflare Workers, Vercel, Netlify, Supabase Edge Functions, PocketBase API — all equal, stateless, rotate on rate-limit.

**Data layer** (intelligent, multi-provider): Turso, Supabase (PostgreSQL), PocketBase (SQLite), Neon. A DataRouter + SchemaRegistry routes queries to the right provider based on collection mapping and strategy — invisible to compute layer and app code.

**Auth**: JWT default (stateless, shared secret, works on all compute providers). Swappable via config.

## Key decisions
- All compute providers are equal — PocketBase has no special status
- DataRouter strategy per config: `primary`, `sharded`, `replicated`, `read-fallback`
- Supabase appears in BOTH layers: Edge Functions (compute) + PostgREST (data)
- App code only calls `computeRouter.call()` or `dataRouter.query()` — never imports adapters
- `enabled: false` removes a provider entirely
- `mode: 'single'` disables rotation; `mode: 'data-only'` skips compute entirely

## Status
- [ ] Phase 0 — Contracts
- [x] Phase 1 — ComputeRouter + Registry + Rotator (28/28 tests)
- [x] Phase 2 — DataRouter + SchemaRegistry (24/24 tests)
- [x] Phase 3 — JWT Auth (12/12 tests)
- [x] Phase 4 — Data adapters: Turso, Supabase, PocketBase, Neon (44/44 tests)
- [x] Phase 5 — Compute adapters: CF, Vercel, Netlify, Supabase Edge, PocketBase (44/44 tests)
- [x] Phase 6 — Config loader (20/20 tests)
- [x] Phase 7 — CLI (manual smoke tests ✓)

## File layout (target)
```
backendkit/
  contracts.js
  src/
    registry.js
    router.js          (compute router)
    rotator.js
    data-router.js
    schema-registry.js
    config-loader.js
  adapters/
    compute/
      cloudflare.js  vercel.js  netlify.js  supabase-edge.js  pocketbase.js  fake.js
    data/
      turso.js  supabase.js  pocketbase.js  neon.js  fake.js
  auth/
    jwt-adapter.js
  cli/index.js
  tests/phase1/ … phase7/
  backendkit.config.json
```

## Status: ALL PHASES COMPLETE

Total: 172/172 tests passing across 6 test files. CLI working.

## Next steps (post-build)
- Write reference implementation: read-later bookmarking API (see PLAN.md for endpoint spec)
- Wire up a real backendkit.config.json with actual provider credentials
- Deploy to Cloudflare Workers + Turso as primary stack
