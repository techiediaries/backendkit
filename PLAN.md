# BackendKit — Plan Index

Full specs are split by phase. **Each session reads only its phase file.**

| Phase | File | Deliverable | Tests | Status |
|-------|------|-------------|-------|--------|
| 1 | [plans/phase1.md](plans/phase1.md) | ComputeRouter + Registry + Rotator | 28 | ✅ done |
| 2 | [plans/phase2.md](plans/phase2.md) | DataRouter + SchemaRegistry | 24 | ✅ done |
| 3 | [plans/phase3.md](plans/phase3.md) | JWT Auth adapter | 12 | ✅ done |
| 4 | [plans/phase4.md](plans/phase4.md) | Data adapters: Turso, Supabase, PocketBase, Neon | 44 | ✅ done |
| 5 | [plans/phase5.md](plans/phase5.md) | Compute adapters: CF, Vercel, Netlify, SB Edge, PB | 44 | ✅ done |
| 6 | [plans/phase6.md](plans/phase6.md) | Config loader | 20 | ✅ done |
| 7 | [plans/phase7.md](plans/phase7.md) | CLI | manual | ✅ done |

## Architecture (summary)

Two independent layers:

**Compute** — rotatable, stateless. ComputeRouter picks first healthy provider, rotates on `providerSignal: 'rate_limited'` or `'down'`. Modes: `rotate`, `single`, `data-only`.

**Data** — intelligent multi-provider. DataRouter + SchemaRegistry map collections to providers. Strategies: `primary`, `sharded`, `replicated`, `read-fallback`. Compute layer never imports a data adapter.

**Auth** — optional JWT. `null` when not configured (reference app uses instanceId instead).

Reference app: read-later bookmarking API. No auth — UUID instanceId from PWA `localStorage`, sent as `X-Bk-Instance` header.
