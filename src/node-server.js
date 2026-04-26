/**
 * serve — run a createHandler() result on Node.js.
 *
 * Bridges Node's http.IncomingMessage / ServerResponse to the Web API
 * Request / Response that createHandler produces. Node.js 18+ has native
 * Request and Response globals so no polyfills are needed.
 *
 * Usage:
 *   import { serve } from './src/node-server.js'
 *   import handler from './demo/app.js'
 *   serve(handler, { port: 3001 })
 *
 * @param {(request: Request) => Promise<Response>} handler
 * @param {{ port?: number }} [opts]
 */
export function serve(handler, { port = 3000 } = {}) {
  // Dynamic import so this file can be imported without error in Deno/Edge
  // (where node:http doesn't exist), even though serve() itself is never
  // called there.
  return import('node:http').then(({ createServer }) => {
    const server = createServer(async (nodeReq, nodeRes) => {
      try {
        // Buffer the request body so we can pass it to the Web API Request
        const chunks = []
        for await (const chunk of nodeReq) chunks.push(chunk)
        const rawBody = Buffer.concat(chunks)

        const url = `http://localhost:${port}${nodeReq.url}`
        const isBodyMethod = !['GET', 'HEAD', 'OPTIONS'].includes(nodeReq.method)

        const webRequest = new Request(url, {
          method: nodeReq.method,
          headers: nodeReq.headers,
          body: isBodyMethod && rawBody.length > 0 ? rawBody : undefined
        })

        const webResponse = await handler(webRequest)

        // Copy status + headers to Node.js response
        const resHeaders = {}
        webResponse.headers.forEach((v, k) => { resHeaders[k] = v })
        nodeRes.writeHead(webResponse.status, resHeaders)

        // Stream the response body
        const resBody = await webResponse.arrayBuffer()
        nodeRes.end(Buffer.from(resBody))

      } catch (err) {
        console.error('[BackendKit] Unhandled error in request cycle:', err)
        if (!nodeRes.headersSent) {
          nodeRes.writeHead(500, { 'Content-Type': 'application/json' })
        }
        nodeRes.end(JSON.stringify({ error: 'Internal server error' }))
      }
    })

    server.listen(port, () => {
      console.log(`BackendKit server  →  http://localhost:${port}`)
    })

    return server
  })
}
