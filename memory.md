# BackendKit — Project Memory

## What it is
Provider-agnostic backend abstraction with two distinct layers:
- **Compute layer** (rotatable): Cloudflare Workers, Vercel, Netlify — stateless, proxy requests, share a data source
- **Data layer** (single active, swappable): PocketBase self-hosted, Supabase
- **Auth layer** (swappable): JWT (default, stateless), PocketBase auth, BetterAuth

## Key insight
PocketBase is **data layer**, not compute layer. Rotation only works for stateless compute providers. You can swap the data layer but not rotate it.

## Status
- [ ] Phase 0 — Contracts (`contracts.js`)
- [ ] Phase 1 — Core Router + Registry + Rotator (28 tests)
- [ ] Phase 2 — JWT Auth + PocketBase auth adapter (16 tests)
- [ ] Phase 3 — PocketBase data adapter (14 tests)
- [ ] Phase 4 — Cloudflare Workers compute adapter (10 tests)
- [ ] Phase 5 — Vercel + Netlify compute adapters (16 tests)
- [ ] Phase 6 — Supabase data adapter (10 tests)
- [ ] Phase 7 — Config loader (18 tests)
- [ ] Phase 8 — CLI (manual)

## Router modes (via config)
- `"rotate"` — use first healthy compute adapter, auto-promote on rate-limit (default)
- `"single"` — use only first enabled adapter, no rotation
- `"data-only"` — skip compute layer, call data adapter directly

## File layout (target)
```
backendkit/
  contracts.js
  src/
    registry.js
    router.js
    rotator.js
    config-loader.js
  adapters/
    compute/
      cloudflare.js
      vercel.js
      netlify.js
      fake.js
    data/
      pocketbase.js
      supabase.js
  auth/
    jwt-adapter.js
    pocketbase-auth-adapter.js
  cli/index.js
  tests/phase1/ … phase8/
  backendkit.config.json
```

## Next session entry point
Phase 0: write `contracts.js` with all JSDoc typedefs (see PLAN.md Phase 0 section).
