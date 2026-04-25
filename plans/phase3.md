# Phase 3 — JWT Auth

**Status:** TODO

**Contracts first:** `contracts/auth.js`
**Files:** `auth/jwt-adapter.js`
**Tests:** `tests/phase3/auth.test.js`
**Exit criteria:** contracts parse + 12 passing tests

**Dependency:** `npm install jose` (zero-dep Web Crypto JWT; works on Vercel/CF/Node/Deno)

---

## `contracts/auth.js`

```js
/**
 * @typedef {Object} AuthCredentials
 * @property {string} [email]
 * @property {string} [password]
 *
 * @typedef {Object} AuthUser
 * @property {string} id
 * @property {string} email
 * @property {Record<string,unknown>} [meta]
 *
 * @typedef {Object} AuthResult
 * @property {string} token
 * @property {AuthUser} user
 *
 * @typedef {Object} AuthAdapter
 * @property {string} id
 * @property {(creds: AuthCredentials) => Promise<AuthResult>} login
 * @property {(token: string) => Promise<AuthUser|null>} verify
 * @property {(token: string) => Promise<void>} logout
 * @property {(token: string) => Promise<AuthResult>} refresh
 */
```

---

## `auth/jwt-adapter.js`

```js
export function createJwtAuthAdapter({ secret, expiresIn = '7d', dataRouter })
```

- `login({ email, password })` — validates against `dataRouter.query({ collection: 'users', action: 'list', filters: { email } })`, signs JWT on match
- `verify(token)` — validates signature + expiry, returns `AuthUser | null` (never throws)
- `logout(token)` — no-op (stateless JWT, no server-side revocation)
- `refresh(token)` — verify old → issue new; throws if expired

Uses `jose`'s `SignJWT` / `jwtVerify` / `importJWTSet` with HS256.
Token payload contains: `{ sub: user.id, email, iat, exp }`.

---

## Test cases (12)

```
login valid creds → token + user
login bad creds → throws AuthError
verify valid → returns user
verify expired → null
verify tampered → null
verify missing → null
logout → void, no throw
refresh valid → new token
refresh expired → throws
token payload contains id + email
token expiry respected
dataRouter called with correct query on login
```
