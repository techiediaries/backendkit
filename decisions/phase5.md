# Phase 5 — Compute Adapters

## Problem

Each compute provider has different URL conventions for reaching deployed functions, different auth header formats, and different ways of signalling that you've hit a rate limit. The compute layer needs to hide all of that behind one interface: `adapter.invoke(request)` → `BackendResponse`.

The structural challenge: the `path` in a `BackendRequest` is always the logical path (`/api/bookmarks`). But each provider might need a different prefix:
- Netlify functions live at `/.netlify/functions/api/bookmarks`
- Supabase Edge Functions live at `/functions/v1/api/bookmarks`
- Cloudflare Workers and Vercel use the path directly

The adapter's job is to translate the logical path to the physical URL.

## Approaches considered

**One generic HTTP adapter with a path-prefix config option**
Tempting, but Vercel has a unique rate-limit signal (`X-RateLimit-Remaining: 0` header) that isn't just a 429 status code. PocketBase routes to `/api/` prefix specifically. The differences aren't just path prefixes — each adapter has at least one unique behaviour. Separate files keep each adapter's logic explicit and readable.

**Path prefix as constructor config (`pathPrefix: '/.netlify/functions'`)**
Rejected for the same reason. Path prefix is one line of code in each adapter. Abstracting it adds indirection without reducing complexity.

## What was built

All five adapters share identical structure:
1. Construct the final URL (`baseUrl + prefix + request.path`)
2. Send the request with the provider-specific auth header
3. Check response: 429 → `rate_limited`, network throw → `down`, non-2xx → `down`
4. Return `{ status, data }` on success

**Cloudflare** — no path prefix. Auth: `Authorization: Bearer ${apiToken}`. `healthCheck()` GETs `/_health`.

**Vercel** — no path prefix. Auth: `Authorization: Bearer ${token}`. Rate-limit detection: checks BOTH HTTP 429 AND `X-RateLimit-Remaining: 0` response header. `healthCheck()` GETs `/api/_health`.

**Netlify** — prepends `/.netlify/functions`. Auth: `Authorization: Bearer ${token}`.

**Supabase Edge** — prepends `/functions/v1`. Auth: `Authorization: Bearer ${anonKey}` (Supabase uses the anon key, not an admin token, for Edge Functions).

**PocketBase compute** — routes to `${url}/api${request.path}`. No auth header at construction time — PocketBase custom hooks handle their own auth. Callers pass auth via `request.headers` if needed.

## Mistakes and corrections

**None — all 44 tests passed on the first run.**

This phase was mechanically similar to Phase 4. The pattern (fetch + signal detection) was established there, so Phase 5 was largely applying the same structure to a different interface shape (`invoke` vs `query`).

The only non-obvious decision was Vercel's dual rate-limit detection, but that was spec'd in advance from reading Vercel's documentation. Worth noting because it's easy to miss: Vercel starts setting `X-RateLimit-Remaining: 0` *before* it starts returning 429. Catching the header means you rotate *before* requests start failing, which keeps the user experience seamless.

## Reader prerequisites

- Phase 1 complete (ComputeAdapter interface, how the Router uses adapters)
- How serverless functions are deployed on each platform (helps understand why the URL prefixes exist)
- HTTP headers basics (Authorization patterns, how to read response headers)
