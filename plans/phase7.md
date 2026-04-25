# Phase 7 — CLI

**Status:** TODO

**File:** `cli/index.js`
**Exit criteria:** manual smoke tests (no automated test file)

---

## Commands

```bash
backendkit status                   # all compute + data providers: state, health
backendkit call GET /api/posts      # invoke through compute router, print JSON
backendkit data list posts          # query DataRouter directly (bypasses compute)
backendkit check compute <id>       # healthCheck on one compute provider
backendkit check data <id>          # healthCheck on one data provider
backendkit rotate                   # manually promote to next healthy compute provider
backendkit config validate          # validate backendkit.config.json
```

---

## `status` output format

```
COMPUTE
Provider          Priority  State          Health
──────────────── ─────────  ─────────────  ──────
cf                0         healthy        ✓
vercel            1         rate_limited   ✗  (cooldown: 42s)
netlify           2         disabled       —
sb-edge           3         healthy        ✓

DATA (strategy: sharded)
Provider          Collections            Health
──────────────── ──────────────────────  ──────
turso-main        posts, sessions, *     ✓
sb-data           files                  ✓
```

---

## Smoke test checklist (manual)

- [ ] `backendkit status` prints table without error
- [ ] `backendkit config validate` passes on valid config, fails on malformed
- [ ] `backendkit call GET /api/health` returns JSON
- [ ] `backendkit data list bookmarks` returns array
- [ ] `backendkit check compute cf` prints health result
- [ ] `backendkit check data turso-main` prints health result
- [ ] `backendkit rotate` promotes to next healthy provider
