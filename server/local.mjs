import { createServer } from 'node:http'
import { createHandler } from './handler.mjs'

function isLegacyDockerUrl(raw) {
  if (!raw) return false
  try {
    const u = new URL(raw)
    const isLoopback = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
    return isLoopback && (u.port === '54329' || u.port === '54328' || u.port === '4174')
  } catch {
    return false
  }
}

function sanitizeCloudEnv(rawEnv) {
  const env = { ...rawEnv }
  // Never dial legacy Docker container ports; leave .env.local untouched on disk.
  if (isLegacyDockerUrl(env.DATABASE_URL)) {
    delete env.DATABASE_URL
  }
  if (isLegacyDockerUrl(env.SUPABASE_URL)) {
    delete env.SUPABASE_URL
  }
  delete env.LOCAL_GOTRUE_URL
  env.APP_ORIGIN = env.APP_ORIGIN || 'http://127.0.0.1:5173'
  return env
}

const port = Number(process.env.API_PORT || 4174)
const runtimeEnv = sanitizeCloudEnv(process.env)
const apiHandler = createHandler(runtimeEnv)

createServer(async (req, res) => {
  await apiHandler(req, res)
}).listen(port, '127.0.0.1', () => {
  const cloudStatus = runtimeEnv.DATABASE_URL ? 'Supabase Cloud configured' : 'local-only (Supabase Cloud not configured)'
  console.log(`Softlab Node API listening on 127.0.0.1:${port} (${cloudStatus})`)
})
