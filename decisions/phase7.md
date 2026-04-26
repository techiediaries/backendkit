# Phase 7 — CLI

## Problem

Once BackendKit is configured, there's no way to inspect it from the terminal. Is CF healthy? Which provider is currently handling requests? What does the DataRouter think the sharded schema looks like? You'd have to read the config file manually and mentally simulate the wiring.

The CLI makes BackendKit observable and operable without writing any code. It's also the first "user-facing" interface — the config loader and routers are library code, but the CLI is what you run in a deploy pipeline or debug session.

## Approaches considered

**Use a CLI framework (`commander`, `yargs`, `meow`)**
Rejected. The command surface is small (7 commands, no flags beyond positional args). A framework would add a dependency and ~50 lines of setup for something that's 20 lines of a plain `switch` on `process.argv`. The CLAUDE.md rule applies: zero-dep solutions for small utilities.

**Live health checks in `status`**
Considered calling `adapter.healthCheck()` on every provider during `status`. Rejected because `status` would require all env vars to be set (to instantiate adapters) and would make network calls just to print a table. Instead, `status` reads the raw config JSON and shows state as configured — providers are shown as `healthy` unless `enabled: false`. Real health checks are in `check compute <id>` and `check data <id>`.

**`rotate` as a manual promotion command**
The first draft imagined `backendkit rotate` as "advance to the next provider now." But BackendKit's rotation is fully automatic — there's no cursor to advance manually, and the registry state is in-process memory that dies when the process exits. `rotate` became an informational command that explains this and prints the current provider list.

## What was built

`cli/index.js` — single file, `#!/usr/bin/env node`, registered as `bin.backendkit` in `package.json`.

`status` — reads raw JSON config (no loadConfig, no env var resolution), renders two tables: COMPUTE and DATA. Shows configured state, not live state.

`call <METHOD> <path>` — calls `loadConfig()`, calls `computeRouter.call()`, prints the response as JSON. This is the one command that makes a real network request through the full stack.

`data <action> <collection>` — calls `dataRouter.query()` directly. Bypasses compute entirely. Useful for debugging data layer issues independently of compute.

`check compute <id>` — reads raw config, builds just the named adapter (without loadConfig), calls `healthCheck()`. Prints `✓ healthy` or `✗ down`.

`check data <id>` — calls loadConfig, queries `__health` collection via dataRouter. If the adapter throws, prints down.

`config validate` — calls `loadConfig()`, prints `✓ Config valid` or the error message.

## Mistakes and corrections

**`check data` can't easily call healthCheck() directly**
Data adapter instances are created inside `loadConfig()` and are not returned. To call `healthCheck()` on a specific data adapter by id, you'd need to either expose adapters from `loadConfig()` or re-implement the adapter instantiation logic in the CLI. Both felt like overengineering for a CLI health check.

Pragmatic solution: query a `__health` collection via dataRouter. If the DB is reachable, it responds (even with an empty result or an error about the table not existing). If the DB is down, it throws and we print `✗ down`. Not a clean interface, but good enough for a CLI diagnostic.

**Lesson:** When internal instances aren't exposed by the public API, CLI commands have to work with what they have. Sometimes that means an indirect probe rather than a direct method call.

## Reader prerequisites

- All previous phases
- How `process.argv` works in Node.js
- What `#!/usr/bin/env node` does (shebang line for CLI executables)
- How `package.json` `bin` field registers a global command
