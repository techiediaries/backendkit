import { SignJWT, jwtVerify } from 'jose'

export class AuthError extends Error {
  constructor(message) {
    super(message)
    this.name = 'AuthError'
  }
}

/**
 * @param {{ secret: string, expiresIn?: string, dataRouter: import('../src/data-router.js').createDataRouter }} opts
 * @returns {import('../contracts/auth.js').AuthAdapter}
 */
export function createJwtAuthAdapter({ secret, expiresIn = '7d', dataRouter }) {
  const key = new TextEncoder().encode(secret)

  async function sign(payload) {
    return new SignJWT(payload)
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime(expiresIn)
      .sign(key)
  }

  return {
    id: 'jwt',

    async login({ email, password }) {
      const result = await dataRouter.query({
        collection: 'users',
        action: 'list',
        filters: { email }
      })
      const users = Array.isArray(result.data) ? result.data : []
      const user = users.find(u => u.email === email && u.password === password)
      if (!user) throw new AuthError('Invalid credentials')
      const token = await sign({ sub: user.id, email: user.email })
      return { token, user: { id: user.id, email: user.email, meta: user.meta } }
    },

    async verify(token) {
      if (!token) return null
      try {
        const { payload } = await jwtVerify(token, key)
        return { id: payload.sub, email: payload.email }
      } catch {
        return null
      }
    },

    async logout(_token) {
      // stateless JWT — no server-side revocation
    },

    async refresh(token) {
      // throws JWTExpired / JWSSignatureVerificationFailed if invalid
      const { payload } = await jwtVerify(token, key)
      const newToken = await sign({ sub: payload.sub, email: payload.email })
      return { token: newToken, user: { id: payload.sub, email: payload.email } }
    }
  }
}
