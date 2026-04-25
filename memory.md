# BackendKit — Project Memory

## What it is
A provider-agnostic backend abstraction layer. One interface to Vercel, Cloudflare Workers, PocketBase (self-hosted), Netlify Functions, Railway, and others. Adapters are swappable at config level; a Rotator automatically switches providers when rate limits are hit.

## Status
- [ ] Phase 0 — Contracts (types, interfaces)
- [ ] Phase 1 — Core Router + Registry + Rotator (pure logic)
- [ ] Phase 2 — PocketBase Adapter (self-hosted)
- [ ] Phase 3 — Vercel Adapter (serverless functions)
- [ ] Phase 4 — Cloudflare Workers Adapter
- [ ] Phase 5 — Additional Adapters (Netlify, Railway, Render, Supabase)
- [ ] Phase 6 — Config-driven setup + hot-swap
- [ ] Phase 7 — CLI + status dashboard

## File layout (target)
```
backendkit/
  contracts.js          # all types / interfaces
  src/
    registry.js         # add/remove/list adapters
    router.js           # pick adapter, skip limited ones
    rotator.js          # handle limit-hit, promote next
    config-loader.js    # parse JSON config into registry
  adapters/
    pocketbase.js
    vercel.js
    cloudflare.js
    netlify.js
    railway.js
    fake.js             # null adapter for tests
  cli/
    index.js
  tests/
    phase1/
    phase2/
    ...
  backendkit.config.json  # user-facing provider config
```

## Key decisions
- All adapters implement the same `ProviderAdapter` interface — zero coupling to concrete providers in app code
- Rotation is automatic on `RATE_LIMITED` or `DOWN` state signals returned by an adapter
- PocketBase is the primary self-hosted option; others are free-tier serverless
- Config file declares provider stack, priority order, and per-provider secrets (env vars)

## Next session entry point
Start with Phase 0: write `contracts.js` (all `@typedef` JSDoc types), then Phase 1 router logic + tests.
