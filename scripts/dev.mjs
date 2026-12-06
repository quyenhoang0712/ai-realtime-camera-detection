import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const envPath = path.join(root, '.env.local')

function parseEnvFile(filePath) {
  const out = {}
  if (!existsSync(filePath)) return out
  for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const idx = trimmed.indexOf('=')
    if (idx > 0) out[trimmed.slice(0, idx)] = trimmed.slice(idx + 1)
  }
  return out
}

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

async function main() {
  const fileEnv = parseEnvFile(envPath)
  const merged = { ...fileEnv, ...process.env }

  const hasCloudDb = Boolean(merged.DATABASE_URL && !isLegacyDockerUrl(merged.DATABASE_URL))
  const hasCloudAuth = Boolean(
    merged.SUPABASE_URL &&
      !isLegacyDockerUrl(merged.SUPABASE_URL) &&
      merged.SUPABASE_PUBLISHABLE_KEY,
  )

  if (hasCloudDb && hasCloudAuth) {
    console.log('[Softlab] Starting Docker-free dev environment (Node API + Supabase Cloud + Vite).')
  } else if (hasCloudDb) {
    console.log('[Softlab] Starting Docker-free dev environment (Node API + Cloud DB; Supabase Auth not configured).')
  } else {
    console.log(
      '[Softlab] Starting Docker-free dev environment (Frontend + Room 01 + PIP ML ready; configure Supabase Cloud in .env.local to enable Admin & Analytics).',
    )
  }

  let api = spawn(process.execPath, ['--env-file-if-exists=.env.local', 'server/local.mjs'], {
    cwd: root,
    stdio: 'inherit',
  })

  const webPort = String(process.env.PORT || 5173)
  const web = spawn(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['run', 'dev', '--prefix', 'web', '--', '--host', '127.0.0.1', '--port', webPort, '--strictPort'],
    {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
      },
    },
  )

  let closing = false
  const shutdown = (signal = 'SIGTERM') => {
    if (closing) return
    closing = true
    api?.kill(signal)
    web.kill(signal)
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))

  // Graceful degradation: if Node API exits mid-session, keep Frontend + Room 01 + PIP alive.
  api.on('exit', (code) => {
    if (!closing) {
      console.warn(
        `\n[Softlab] Node API exited (code ${code ?? 1}). Frontend, Room 01, and PIP ML continue running locally.\n`,
      )
      api = null
    }
  })

  web.on('exit', (code) => {
    if (!closing) {
      shutdown('SIGTERM')
      process.exit(code ?? 0)
    }
  })
}

main().catch((err) => {
  console.error(err.message)
  process.exit(1)
})
