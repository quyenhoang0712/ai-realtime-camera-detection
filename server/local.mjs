import { createServer } from 'node:http'
import { createHandler } from './handler.mjs'

const port = Number(process.env.API_PORT || 4174)
const gotrueTarget = process.env.LOCAL_GOTRUE_URL
const apiHandler = createHandler({
  ...process.env,
  APP_ORIGIN: process.env.APP_ORIGIN || 'http://127.0.0.1:5173',
})

createServer(async (req, res) => {
  // In local Docker dev, route /auth/v1/* to standalone GoTrue (which mounts routes at /).
  if (gotrueTarget && req.url?.startsWith('/auth/v1/')) {
    try {
      const targetUrl = gotrueTarget + req.url.slice('/auth/v1'.length)
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const headers = {}
      if (req.headers['content-type']) headers['content-type'] = req.headers['content-type']
      if (req.headers.apikey) headers.apikey = req.headers.apikey
      if (req.headers.authorization) headers.authorization = req.headers.authorization
      const upstream = await fetch(targetUrl, {
        method: req.method,
        headers,
        body: ['GET', 'HEAD'].includes(req.method || 'GET') ? undefined : Buffer.concat(chunks),
      })
      res.statusCode = upstream.status
      const ct = upstream.headers.get('content-type')
      if (ct) res.setHeader('Content-Type', ct)
      res.end(Buffer.from(await upstream.arrayBuffer()))
    } catch {
      res.statusCode = 502
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error: 'Local Auth service unavailable' }))
    }
    return
  }
  await apiHandler(req, res)
}).listen(port, '127.0.0.1', () => console.log('Softlab API listening on loopback port', port))
