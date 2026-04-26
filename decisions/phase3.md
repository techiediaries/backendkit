# Phase 3 — JWT Auth

## Problem

BackendKit needs an auth adapter that works identically on Cloudflare Workers, Vercel, Netlify, and Node.js. The constraint is brutal: Cloudflare Workers and Supabase Edge Functions run in V8 isolates with no Node.js APIs — no `crypto` module, no `Buffer`, no `fs`. Any auth library that touches Node.js internals will fail silently or throw at runtime on those platforms.

The secondary constraint: auth must be optional. The reference app (read-later bookmarks) uses no auth at all — identity is a UUID instanceId. The auth adapter should be `null` when not configured, not a no-op stub.

## Approaches considered

**`jsonwebtoken` (the npm standard)**
Rejected. Uses Node.js `crypto` under the hood. Fails on Cloudflare Workers and Supabase Edge. Also requires `Buffer` for base64 operations. Would work on Vercel (Node.js runtime) but break on every V8 isolate provider.

**Custom JWT implementation**
Rejected. JWT signing and verification with Web Crypto is non-trivial to get right — especially the subtle differences between `HS256` and `RS256`, base64url encoding, and timing-safe comparison. Rolling your own crypto is how you introduce security bugs.

**`jose` (chosen)**
Zero native dependencies. Built entirely on the Web Crypto API (`crypto.subtle`) which is available in every modern runtime — Node.js 16+, Cloudflare Workers, Deno, Bun, Supabase Edge, browsers. The same code runs everywhere. `SignJWT` and `jwtVerify` are the only two functions needed.

## What was built

`createJwtAuthAdapter({ secret, expiresIn, dataRouter })` — returns an `AuthAdapter`:

- `login()` queries the `users` collection via the injected `dataRouter`, matches `email + password`, signs a JWT with `{ sub: userId, email }` payload using HS256.
- `verify()` calls `jwtVerify()`, catches ALL errors (expired, tampered, malformed), returns `AuthUser | null`. Never throws — callers get a simple null check.
- `logout()` is an intentional no-op. Stateless JWT has no server-side revocation. The method exists to satisfy the `AuthAdapter` interface so you can swap in a stateful auth adapter later without changing calling code.
- `refresh()` verifies the old token (throws if expired or invalid) then signs a new one. This is the one place where expiry errors propagate — the caller must handle "refresh token expired."

`AuthError` — a named class exported from the module. Callers can `instanceof AuthError` to distinguish auth failures from unexpected errors.

## Mistakes and corrections

**Refresh test checked byte equality of tokens**
The test `expect(refreshed.token).not.toBe(token)` failed. Login and refresh ran within the same second, so both tokens had identical `iat` (issued-at) timestamps. JWT is deterministic given the same payload — same payload + same key + same timestamp = identical bytes.

The test was wrong, not the code. The intent was "refresh returns a usable token," not "refresh returns a byte-different token." Fixed by replacing the byte-equality check with `await adapter.verify(refreshed.token)` — verifying the refreshed token is independently valid. That's what actually matters.

**Lesson:** Never test token identity by byte comparison. Test token *validity* instead. Tokens issued within the same second are legitimately identical.

**`verify()` must catch all jose error subtypes**
Initially considered catching only `JWTExpired`. But `jwtVerify` can throw `JWSSignatureVerificationFailed` (tampered), `JWTMalformed` (garbage string), `JWTClaimValidationFailed` (valid signature but wrong issuer/audience). Catching all errors and returning `null` is correct — from the caller's perspective, any invalid token is equally "not authenticated."

## Reader prerequisites

- What a JWT is: header.payload.signature, base64url encoded
- What HS256 means (HMAC-SHA256 symmetric signing)
- The difference between signing (proving you issued it) and encryption (hiding the contents) — JWTs are signed, not encrypted; the payload is readable by anyone
- Why stateless auth (JWT) scales better than stateful (session DB) on serverless platforms
