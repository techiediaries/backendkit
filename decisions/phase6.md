# Phase 6 — Config Loader

## Problem

After five phases of building adapters, there's a problem: app code would have to import every adapter directly, check which ones are enabled, instantiate them with the right options, wire them into the registry and routers, and pass the DataRouter into the auth adapter. That's 30+ lines of plumbing that every BackendKit user would have to write and maintain.

The config loader is the only place in the entire codebase that imports concrete adapters. Everything else — app code, compute functions, the CLI — calls `loadConfig()` and gets back ready-to-use `{ computeRouter, dataRouter, authAdapter }`. It's the composition root.

A second problem: config files can't safely contain credentials. The config must support `${ENV_VAR}` placeholders that resolve from `process.env` at load time, not at commit time.

## Approaches considered

**Class-based builder (`new BackendKitBuilder().addProvider(...).build()`)**
Rejected. Fluent builders are harder to serialise to JSON, harder to validate, and require the user to know the API surface before writing any config. A plain JSON config file is inspectable, diffable, and writable by non-programmers.

**Resolving env vars lazily (at first use)**
Rejected. If `${TURSO_TOKEN}` is missing, you want to know at startup — not on the first request in production. `resolveAll()` walks the entire config tree before instantiating any adapter. Missing env var = immediate throw with the variable name. The error surfaces before any adapters are constructed.

**Adapter id from constructor (url/connection string)**
Each adapter naturally uses its URL or connection string as its `id`. But `SchemaRegistry` needs to match provider ids from the config (e.g. `'turso-main'`) to adapter instances. If the adapter's `id` is `'https://db.turso.io'`, the schema entry `{ posts: 'turso-main' }` won't match.

**Chosen solution:** After constructing each data adapter, override `adapter.id = cfg.id`. The config's human-readable id takes precedence. This is a post-construction mutation — not elegant, but it keeps adapter constructors simple (they don't need to accept an `id` parameter) and doesn't change the adapter interface.

## What was built

`loadConfig(pathOrObject)` — accepts either a file path string or a plain config object. File path → reads and parses JSON, wraps parse errors with the file path in the message. Config object → used directly.

`resolveAll(obj)` — recursive walk that replaces `${VAR}` strings with `process.env[VAR]`. Throws with the variable name if not set. Handles nested objects, arrays, and primitives.

`buildComputeAdapter(cfg)` / `buildDataAdapter(cfg)` — switch on `type`, throw with the valid-types list if unknown. This is intentional: unknown type in config is a user error that needs a clear message, not a silent fallback.

`mode: 'data-only'` → `computeRouter` is `null`. No compute registry is built.
`auth` block absent → `authAdapter` is `null`. No JWT adapter constructed.
`enabled: false` → adapter skipped entirely. Not added to registry, not instantiated.

## Mistakes and corrections

**Adapter id override discovered mid-implementation**
While writing tests for the sharded schema config, it became clear that data adapters constructed by `buildDataAdapter()` had their URL as their `id` (e.g. `https://db.turso.io`), but the schema registry was being told the provider id was `'turso-main'` (from `config.data.schema.default`). The registry couldn't find the adapter.

The fix was to override `id` immediately after construction: `adapter.id = cfg.id`. This was found during implementation, not testing — the test would have caught it, but recognising the mismatch while writing the wiring code was faster.

**Lesson:** When adapters derive their id from constructor params (url, connection string), and those params won't match the human-readable config ids, you need an explicit id mapping step. The config loader is the right place for that translation.

## Reader prerequisites

- All previous phases (the config loader instantiates everything from phases 1-5)
- What a composition root is — the single place in an application where all dependencies are wired together
- Environment variables and why credentials belong there, not in committed config files
- JSON.parse error handling (what `SyntaxError` looks like, why wrapping it adds value)
