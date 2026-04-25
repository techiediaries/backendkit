import { describe, it, expect, vi } from 'vitest'
import { SignJWT, decodeJwt } from 'jose'
import { createJwtAuthAdapter, AuthError } from '../../auth/jwt-adapter.js'

const SECRET = 'test-secret-32-chars-long-enough!'
const KEY = new TextEncoder().encode(SECRET)

function makeDataRouter(users = []) {
  return {
    async query({ collection, action, filters }) {
      if (collection === 'users' && action === 'list') {
        const result = users.filter(u => u.email === filters?.email)
        return { status: 200, data: result }
      }
      return { status: 200, data: [] }
    }
  }
}

async function makeExpiredToken(payload = { sub: 'u1', email: 'a@b.com' }) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) - 10)
    .sign(KEY)
}

// ── Auth ──────────────────────────────────────────────────────────────────────

describe('JWT Auth', () => {
  const user = { id: 'u1', email: 'alice@example.com', password: 'secret' }

  it('login valid creds → token + user', async () => {
    const adapter = createJwtAuthAdapter({ secret: SECRET, dataRouter: makeDataRouter([user]) })
    const result = await adapter.login({ email: user.email, password: user.password })
    expect(result.token).toBeTruthy()
    expect(result.user.id).toBe('u1')
    expect(result.user.email).toBe(user.email)
  })

  it('login bad creds → throws AuthError', async () => {
    const adapter = createJwtAuthAdapter({ secret: SECRET, dataRouter: makeDataRouter([user]) })
    await expect(adapter.login({ email: user.email, password: 'wrong' }))
      .rejects.toBeInstanceOf(AuthError)
  })

  it('verify valid → returns user', async () => {
    const adapter = createJwtAuthAdapter({ secret: SECRET, dataRouter: makeDataRouter([user]) })
    const { token } = await adapter.login({ email: user.email, password: user.password })
    const result = await adapter.verify(token)
    expect(result).not.toBeNull()
    expect(result.id).toBe('u1')
    expect(result.email).toBe(user.email)
  })

  it('verify expired → null', async () => {
    const adapter = createJwtAuthAdapter({ secret: SECRET, dataRouter: makeDataRouter() })
    const token = await makeExpiredToken()
    expect(await adapter.verify(token)).toBeNull()
  })

  it('verify tampered → null', async () => {
    const adapter = createJwtAuthAdapter({ secret: SECRET, dataRouter: makeDataRouter([user]) })
    const { token } = await adapter.login({ email: user.email, password: user.password })
    const [h, , s] = token.split('.')
    const tampered = `${h}.eyJzdWIiOiJoYWNrZXIifQ.${s}`
    expect(await adapter.verify(tampered)).toBeNull()
  })

  it('verify missing → null', async () => {
    const adapter = createJwtAuthAdapter({ secret: SECRET, dataRouter: makeDataRouter() })
    expect(await adapter.verify(null)).toBeNull()
    expect(await adapter.verify('')).toBeNull()
    expect(await adapter.verify(undefined)).toBeNull()
  })

  it('logout → void, no throw', async () => {
    const adapter = createJwtAuthAdapter({ secret: SECRET, dataRouter: makeDataRouter([user]) })
    const { token } = await adapter.login({ email: user.email, password: user.password })
    await expect(adapter.logout(token)).resolves.toBeUndefined()
  })

  it('refresh valid → new token', async () => {
    const adapter = createJwtAuthAdapter({ secret: SECRET, dataRouter: makeDataRouter([user]) })
    const { token } = await adapter.login({ email: user.email, password: user.password })
    const refreshed = await adapter.refresh(token)
    expect(refreshed.token).toBeTruthy()
    expect(refreshed.user.id).toBe('u1')
    // refreshed token must itself be verifiable
    const verified = await adapter.verify(refreshed.token)
    expect(verified?.id).toBe('u1')
  })

  it('refresh expired → throws', async () => {
    const adapter = createJwtAuthAdapter({ secret: SECRET, dataRouter: makeDataRouter() })
    const token = await makeExpiredToken()
    await expect(adapter.refresh(token)).rejects.toThrow()
  })

  it('token payload contains id + email', async () => {
    const adapter = createJwtAuthAdapter({ secret: SECRET, dataRouter: makeDataRouter([user]) })
    const { token } = await adapter.login({ email: user.email, password: user.password })
    const payload = decodeJwt(token)
    expect(payload.sub).toBe('u1')
    expect(payload.email).toBe(user.email)
  })

  it('token expiry respected', async () => {
    const adapter = createJwtAuthAdapter({ secret: SECRET, expiresIn: '1h', dataRouter: makeDataRouter([user]) })
    const { token } = await adapter.login({ email: user.email, password: user.password })
    const payload = decodeJwt(token)
    const nowSec = Math.floor(Date.now() / 1000)
    expect(payload.exp).toBeGreaterThan(nowSec + 3500)
    expect(payload.exp).toBeLessThanOrEqual(nowSec + 3600)
  })

  it('dataRouter called with correct query on login', async () => {
    const querySpy = vi.fn().mockResolvedValue({ status: 200, data: [user] })
    const adapter = createJwtAuthAdapter({ secret: SECRET, dataRouter: { query: querySpy } })
    await adapter.login({ email: user.email, password: user.password })
    expect(querySpy).toHaveBeenCalledWith({
      collection: 'users',
      action: 'list',
      filters: { email: user.email }
    })
  })
})
