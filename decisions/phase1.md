# Phase 1 — ComputeRouter + Registry + Rotator

## Problem

Without a registry and rotator, you'd hardcode which compute provider handles each request. When that provider hits its rate limit, requests fail. There's no way to automatically promote a healthy alternative. This phase builds the switching mechanism — the part that watches provider health and routes around failures invisibly.

The challenge: rotation needs to be *policy-based*, not random. If you have Cloudflare (fast, global), Vercel (reliable, generous limits), and Netlify (fallback) — you want Cloudflare first every time, Vercel only when CF is limited, Netlify only when both are unavailable. Priority ordering, not round-robin.

## Approaches considered

**Round-robin rotation**
Rejected. Round-robin distributes load evenly but ignores cost hierarchy. Free-tier providers have different limits — you want to exhaust the most generous one first, not spread usage across all of them equally.

**Sticky routing with manual failover**
Rejected. Requires operator intervention when a provider hits its limit. The whole point is automatic recovery.

**Priority-ordered rotation with state tracking (chosen)**
Each adapter has a `priority` number. The registry always returns adapters sorted by priority ascending. The rotator picks the first `healthy` one. When an adapter signals `rate_limited` or `down`, the rotator marks it and skips it next time. Simple, predictable, testable.

**Three modes: rotate / single / data-only**
`single` mode was added for cases where you genuinely only have one provider and want an immediate error rather than a silent empty fallback. `data-only` was added for the DataRouter bypass path — some queries don't need a compute layer at all.

## What was built

`Registry` — stores adapters with their state (`healthy`, `rate_limited`, `down`). Filters out `enabled: false` adapters at `list()` time, not at add time. Sorted by priority on every `list()` call. Throws on duplicate id — config bugs should be loud.

`Rotator` — thin layer on top of Registry. `nextHealthy()` asks the registry for the sorted list and returns the first entry whose state is `healthy`. `markLimited()` / `markDown()` / `markHealthy()` update Registry state. The Rotator doesn't own state — Registry does.

`Router` — orchestrates the loop. In `rotate` mode: call `nextHealthy()`, invoke the adapter, check `providerSignal` on the response, mark the adapter and retry if signalled. `maxRetries` limits the loop. `ProviderExhaustedError` is a named class (not a string) so callers can `instanceof`-check it.

`FakeComputeAdapter` — configurable fake: `failWith` param makes `invoke()` return a `providerSignal`, `response` param sets the success response. Tests never touch a real HTTP endpoint.

## Mistakes and corrections

**`providerSignal` on the response, not as a thrown error**
Early instinct was to throw a custom error from `invoke()` when rate-limited. Changed to returning `{ providerSignal: 'rate_limited' }` in the response object. Reason: throwing makes it impossible to distinguish "adapter threw because of a bug" from "adapter signalled intentional rate-limit." A response field is explicit.

**`maxRetries` counts rotation attempts, not total calls**
Initially ambiguous. Clarified: `maxRetries: 2` means try 2 additional providers after the first fails, for a maximum of 3 total attempts. Not 2 total calls. Named `maxRetries` not `maxAttempts` to make this explicit.

**`enabled: false` excluded at `list()` time, not construction time**
First draft excluded disabled adapters when they were added to the registry. Changed to filter at `list()` time. This means you can re-enable an adapter at runtime by updating its state without rebuilding the registry.

## Reader prerequisites

- JavaScript async/await and Promises
- What a "rate limit" is in the context of serverless platforms
- Basic HTTP status codes (429 = Too Many Requests)
- ESM `import`/`export` syntax
