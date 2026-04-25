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
