/**
 * @typedef {Object} PushSubscription
 * @property {string} endpoint
 * @property {string} p256dh
 * @property {string} auth
 *
 * @typedef {Object} PushPayload
 * @property {string} title
 * @property {string} [body]
 * @property {string} [url]
 * @property {string} [icon]
 *
 * @typedef {Object} PushAdapter
 * @property {(instanceId: string, sub: PushSubscription) => Promise<void>} subscribe
 * @property {(instanceId: string) => Promise<void>} unsubscribe
 * @property {(instanceId: string, payload: PushPayload) => Promise<void>} send
 * @property {() => Promise<number>} sendDue
 */
