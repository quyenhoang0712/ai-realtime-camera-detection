import { createHmac } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import postgres from 'postgres'
import { ensureLocalStack } from './local-stack.mjs'

const root = path.resolve(import.meta.dirname, '..')
const envPath = path.join(root, '.env.local')
const opsPath = path.join(root, '.env.local.ops')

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

function signServiceRole(secret) {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const head = b64({ alg: 'HS256', typ: 'JWT' })
  const body = b64({ role: 'service_role', iss: 'supabase', iat: now, exp: now + 300 })
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')
  return `${head}.${body}.${sig}`
}

function ask(question, hidden = false) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise((resolve) => {
    if (hidden && process.stdin.isTTY) {
      const origWrite = rl._writeToOutput
      rl._writeToOutput = function (str) {
        if (str.startsWith(question)) origWrite.call(rl, question)
      }
    }
    rl.question(question, (ans) => {
      rl.close()
      if (hidden) process.stdout.write('\n')
      resolve(ans.trim())
    })
  })
}

async function main() {
  await ensureLocalStack()
  const env = { ...parseEnvFile(envPath), ...process.env }
  const ops = parseEnvFile(opsPath)

  const ownerUrl = process.env.OWNER_DATABASE_URL || ops.LOCAL_PG_OWNER_URL
  const authBaseUrl = ops.LOCAL_GOTRUE_URL || (env.SUPABASE_URL ? `${env.SUPABASE_URL}/auth/v1` : '')
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    (ops.LOCAL_JWT_SECRET ? signServiceRole(ops.LOCAL_JWT_SECRET) : '')

  if (!ownerUrl || !authBaseUrl || !serviceKey) {
    throw new Error(
      'Missing owner DB or Auth service key. Run local stack or set OWNER_DATABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
    )
  }

  let email = (process.env.ADMIN_EMAIL || process.argv[2] || '').trim().toLowerCase()
  if (!email) email = (await ask('Admin email: ')).toLowerCase()
  if (!email || !email.includes('@')) throw new Error('A valid admin email is required.')

  let password = process.env.ADMIN_PASSWORD || ''
  if (!password) password = await ask('Admin password (min 10 chars): ', true)
  if (password.length < 10) throw new Error('Password must be at least 10 characters.')

  let displayName = (process.env.ADMIN_DISPLAY_NAME || process.argv[3] || '').trim()
  if (!displayName && process.stdin.isTTY && !process.env.ADMIN_EMAIL && !process.argv[2]) {
    displayName = await ask('Display name (optional, e.g. Casablanca): ')
  }
  const userMetadata = displayName ? { display_name: displayName, full_name: displayName } : undefined

  const createRes = await fetch(`${authBaseUrl}/admin/users`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      ...(userMetadata ? { user_metadata: userMetadata } : {}),
    }),
  })

  let userId = ''
  if (createRes.ok) {
    const created = await createRes.json()
    userId = created.id || created.user?.id || ''
  } else {
    const listRes = await fetch(`${authBaseUrl}/admin/users?per_page=200`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
    })
    if (!listRes.ok) throw new Error(`Auth admin API failed (${createRes.status})`)
    const listData = await listRes.json()
    const match = (listData.users || []).find((u) => (u.email || '').toLowerCase() === email)
    if (!match) throw new Error(`Failed to provision Auth user (${createRes.status})`)
    userId = match.id
    await fetch(`${authBaseUrl}/admin/users/${userId}`, {
      method: 'PUT',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        password,
        email_confirm: true,
        ...(userMetadata ? { user_metadata: userMetadata } : {}),
      }),
    })
  }

  if (!userId) throw new Error('Could not resolve administrator user UUID.')

  const local = ['127.0.0.1', 'localhost'].includes(new URL(ownerUrl).hostname)
  const sql = postgres(ownerUrl, { max: 1, ssl: local ? false : { rejectUnauthorized: true }, onnotice: () => {} })
  try {
    await sql`insert into softlab.admin_users(user_id) values(${userId}) on conflict do nothing`
    await sql`insert into softlab.admin_audit_logs(user_id, action) values(${userId}, 'admin_provisioned')`
  } finally {
    await sql.end()
  }

  console.log(`Provisioned Softlab administrator (${email}) -> softlab.admin_users (${userId.slice(0, 8)}…).`)
}

main().catch((err) => {
  console.error(err.message)
  process.exit(1)
})
