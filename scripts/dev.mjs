import { spawn } from 'node:child_process'
import path from 'node:path'
import { ensureLocalStack } from './local-stack.mjs'

const root = path.resolve(import.meta.dirname, '..')

async function main() {
  await ensureLocalStack()

  const api = spawn(process.execPath, ['--env-file-if-exists=.env.local', 'server/local.mjs'], {
    cwd: root,
    stdio: 'inherit',
  })

  const web = spawn(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['run', 'dev', '--prefix', 'web', '--', '--host', '127.0.0.1', '--port', '5173', '--strictPort'],
    { cwd: root, stdio: 'inherit' },
  )

  let closing = false
  const shutdown = (signal = 'SIGTERM') => {
    if (closing) return
    closing = true
    api.kill(signal)
    web.kill(signal)
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))

  api.on('exit', (code) => {
    if (!closing) {
      shutdown('SIGTERM')
      process.exit(code ?? 1)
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
