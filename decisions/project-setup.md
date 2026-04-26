# Project Setup — Design Decisions

## Problem

The goal was a backend abstraction layer that lets you run the same API on Vercel, Cloudflare Workers, Netlify, Supabase Edge, or a self-hosted PocketBase — and rotate between them automatically when one hits a rate limit. Free-tier services all have limits; the solution was to treat them all as equals and let the system decide which one handles each request.

The harder question was: what happens to the data layer when you rotate compute? If Vercel handles request 1 and Cloudflare handles request 2, they both need access to the same data. You can't rotate a database the way you rotate a stateless function.

## Approaches considered

**Option A — PocketBase as the central data store, compute providers as thin proxies**
The initial instinct was to make PocketBase the "real" backend (it has its own DB, auth, file storage) and treat Vercel/CF/Netlify as proxies that forward to it. Rejected because it gives PocketBase special status — if PocketBase goes down, everything goes down. The whole point was no single point of failure.

**Option B — Each compute provider runs independently with its own DB**
Rejected immediately. You'd have data fragmentation — bookmarks saved via Vercel wouldn't be visible via Cloudflare.

**Option C (chosen) — Shared external DB, rotatable compute**
Separate the concerns completely. Compute providers are stateless function runners — they rotate freely. Data lives in an external provider (Turso, Supabase, Neon, PocketBase) that all compute providers query through a shared DataRouter. Rotating compute has zero impact on data. Swapping a data provider updates config only.

**Why Turso as the default data provider:**
- 1 billion reads/month on the free tier
- Never pauses (Supabase pauses inactive projects after 1 week on free tier)
- Global edge SQLite — low latency from any compute provider
- Works over HTTP from any runtime (no native drivers needed)

## What was built (structural overview)

Two completely independent layers:

```
Compute layer (rotatable)
  ComputeRouter → Registry → Rotator
  Providers: CF, Vercel, Netlify, Supabase Edge, PocketBase
  All equal. Rotate on providerSignal: 'rate_limited' or 'down'.

Data layer (intelligent routing)
  DataRouter → SchemaRegistry
  Providers: Turso, Supabase, PocketBase, Neon
  Collections mapped to providers. Strategy controls routing.
```

App code only calls `computeRouter.call()` or `dataRouter.query()`. Neither layer knows the other exists except that compute providers *can* call the DataRouter — they don't import adapters directly.

## Mistakes and corrections

**Mistake 1 — PocketBase as a privileged provider**
The first design draft treated PocketBase as a special central data store with compute providers as satellites. The user corrected this: "pocket is another self-hosted backend that has no privileges." This fundamentally changed the architecture — PocketBase became just another entry in both the compute and data adapter lists, nothing more.

**Mistake 2 — One giant contracts.js**
The initial plan had a single `contracts.js` at the project root containing all type definitions for all phases. The user caught this: "but not one giant contracts file but by phase??" Each phase now opens by writing its own `contracts/<phase>.js` — so a Phase 3 session only reads `contracts/auth.js`, not 200 lines of unrelated types.

**Mistake 3 — One giant PLAN.md**
The full phase specification was written as a single 780-line PLAN.md. Every new session had to read the entire file to get one phase's details. Corrected by splitting into `plans/phase1.md` through `plans/phase7.md` — each session reads only the ~50-line file it needs. PLAN.md became a 1-page index table.

**Mistake 4 — node_modules committed**
The first git commit included all of `node_modules/` (730 files). Fixed by adding `.gitignore` with `node_modules/`, running `git rm -r --cached node_modules/`, and recommitting. Lesson: always verify `.gitignore` exists before the first commit, not after.

**Mistake 5 — Insufficient commit messages**
The first Phase 1 commit message was rejected. The user pointed out the git log needs to be tutorial-grade because it will be used to write a tutorial. Rewrote with `## What was built`, `## Design decisions`, and `## Phase exit criteria` sections. This standard was then added to the global CLAUDE.md for all future projects.

## Reader prerequisites

- Understanding of free-tier serverless platforms (Vercel, Cloudflare Workers)
- Basic HTTP request/response model
- Why stateless compute ≠ stateful data (the core insight this project builds on)
- ESM modules (`import`/`export`) — the project uses `"type": "module"` throughout
