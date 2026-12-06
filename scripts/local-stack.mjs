import { createHmac, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import postgres from 'postgres'

const root = path.resolve(import.meta.dirname, '..')
const envPath = path.join(root, '.env.local')
const opsPath = path.join(root, '.env.local.ops')
const migrationPath = path.join(root, 'supabase', 'migrations', '20261203024451_admin_analytics.sql')

const PG_CONTAINER = 'softlab-pg-local'
const AUTH_CONTAINER = 'softlab-auth-local'
const PG_PORT = 54329
const AUTH_PORT = 54328
const PG_VOLUME = 'softlab_pg_local_data'

function signJwt(payload, secret) {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const head = b64({ alg: 'HS256', typ: 'JWT' })
  const body = b64(payload)
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')
  return `${head}.${body}.${sig}`
}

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

function docker(args, opts = {}) {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: opts.stdio || 'pipe' }).trim()
}

function hasDocker() {
  try {
    docker(['info'])
    return true
  } catch {
    return false
  }
}

function containerState(name) {
  try {
    return docker(['inspect', '-f', '{{.State.Running}}', name])
  } catch {
    return null
  }
}

async function waitForPostgres(url) {
  for (let i = 0; i < 40; i++) {
    const sql = postgres(url, { max: 1, connect_timeout: 2, ssl: false, onnotice: () => {} })
    try {
      await sql`select 1`
      await sql.end()
      return
    } catch {
      await sql.end({ timeout: 1 }).catch(() => {})
      await new Promise((r) => setTimeout(r, 500))
    }
  }
  throw new Error('Timed out waiting for local PostgreSQL on port ' + PG_PORT)
}

async function waitForAuth(url) {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${url}/health`)
      if (res.ok) return
    } catch {
      // Retry until GoTrue completes startup migrations.
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error('Timed out waiting for local GoTrue Auth on port ' + AUTH_PORT)
}

export async function ensureLocalStack({ forceManaged = false } = {}) {
  const existingEnv = parseEnvFile(envPath)
  const existingOps = parseEnvFile(opsPath)

  // Respect user-supplied external/Supabase CLI URLs unless managed local stack was explicitly requested.
  if (
    !forceManaged &&
    existingEnv.DATABASE_URL &&
    existingEnv.SUPABASE_URL &&
    !existingEnv.LOCAL_GOTRUE_URL
  ) {
    return { managed: false, env: existingEnv }
  }

  if (!hasDocker()) {
    throw new Error(
      'Docker daemon is not running. Start Docker Desktop or configure .env.local with your own PostgreSQL and Supabase Auth URLs.',
    )
  }

  const ownerPassword = existingOps.LOCAL_PG_OWNER_PASSWORD || randomBytes(24).toString('hex')
  const appPassword = existingOps.LOCAL_PG_APP_PASSWORD || randomBytes(24).toString('hex')
  const jwtSecret = existingOps.LOCAL_JWT_SECRET || randomBytes(32).toString('hex')
  const rateLimitSecret = existingEnv.RATE_LIMIT_SECRET || randomBytes(32).toString('hex')

  const ownerUrl = `postgres://postgres:${ownerPassword}@127.0.0.1:${PG_PORT}/softlab_local`
  const authDbUrl = `postgres://supabase_auth_admin:${ownerPassword}@host.docker.internal:${PG_PORT}/softlab_local?sslmode=disable`
  const appUrl = `postgres://softlab_app:${appPassword}@127.0.0.1:${PG_PORT}/softlab_local`
  const gotrueUrl = `http://127.0.0.1:${AUTH_PORT}`
  const apiPort = Number(existingEnv.API_PORT || 4174)
  const supabaseUrl = `http://127.0.0.1:${apiPort}`

  const iat = Math.floor(Date.now() / 1000)
  const publishableKey =
    existingEnv.SUPABASE_PUBLISHABLE_KEY ||
    signJwt({ role: 'anon', iss: 'supabase', iat, exp: iat + 315360000 }, jwtSecret)

  const pgRunning = containerState(PG_CONTAINER)
  if (pgRunning === null) {
    docker([
      'run',
      '-d',
      '--name',
      PG_CONTAINER,
      '-e',
      `POSTGRES_PASSWORD=${ownerPassword}`,
      '-e',
      'POSTGRES_DB=softlab_local',
      '-p',
      `127.0.0.1:${PG_PORT}:5432`,
      '-v',
      `${PG_VOLUME}:/var/lib/postgresql/data`,
      'postgres:15-alpine',
    ])
  } else if (pgRunning !== 'true') {
    docker(['start', PG_CONTAINER])
  }

  await waitForPostgres(ownerUrl)

  const ownerSql = postgres(ownerUrl, { max: 1, ssl: false, onnotice: () => {} })
  try {
    await ownerSql`create schema if not exists auth`
    await ownerSql`
      do $$
      begin
        if not exists (select 1 from pg_roles where rolname = 'authenticated') then
          create role authenticated nologin;
        end if;
        if not exists (select 1 from pg_roles where rolname = 'anon') then
          create role anon nologin;
        end if;
        if not exists (select 1 from pg_roles where rolname = 'service_role') then
          create role service_role nologin;
        end if;
        if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
          create role supabase_auth_admin login superuser;
        end if;
      end $$`
    await ownerSql.unsafe(`alter role supabase_auth_admin with login superuser password '${ownerPassword.replaceAll("'", "''")}'`)
    await ownerSql`alter role supabase_auth_admin set search_path = auth, public`
    await ownerSql`grant all on schema auth to supabase_auth_admin, postgres`
    await ownerSql`grant usage on schema auth to authenticated, anon, service_role`

    const [{ exists: schemaExists }] = await ownerSql`
      select exists(select 1 from information_schema.schemata where schema_name = 'softlab') as exists`
    if (!schemaExists) {
      // Wait for auth.users table before applying softlab.admin_users FK if GoTrue hasn't initialized yet.
      // Start GoTrue right below, then apply the migration once auth.users exists.
    }
  } finally {
    await ownerSql.end()
  }

  const authRunning = containerState(AUTH_CONTAINER)
  if (authRunning === null) {
    docker([
      'run',
      '-d',
      '--name',
      AUTH_CONTAINER,
      '--add-host',
      'host.docker.internal:host-gateway',
      '-p',
      `127.0.0.1:${AUTH_PORT}:9999`,
      '-e',
      'GOTRUE_API_HOST=0.0.0.0',
      '-e',
      'GOTRUE_API_PORT=9999',
      '-e',
      `API_EXTERNAL_URL=${gotrueUrl}`,
      '-e',
      'GOTRUE_SITE_URL=http://127.0.0.1:5173',
      '-e',
      'GOTRUE_DB_DRIVER=postgres',
      '-e',
      'GOTRUE_DB_NAMESPACE=auth',
      '-e',
      `GOTRUE_DB_DATABASE_URL=${authDbUrl}`,
      '-e',
      'GOTRUE_DISABLE_SIGNUP=true',
      '-e',
      'GOTRUE_JWT_ADMIN_ROLES=service_role',
      '-e',
      'GOTRUE_JWT_AUD=authenticated',
      '-e',
      'GOTRUE_EXTERNAL_EMAIL_ENABLED=true',
      '-e',
      'GOTRUE_MAILER_AUTOCONFIRM=true',
      '-e',
      `GOTRUE_JWT_SECRET=${jwtSecret}`,
      'supabase/gotrue:v2.199.0',
    ])
  } else if (authRunning !== 'true') {
    docker(['start', AUTH_CONTAINER])
  }

  await waitForAuth(gotrueUrl)

  const migrateSql = postgres(ownerUrl, { max: 1, ssl: false, onnotice: () => {} })
  try {
    const [{ exists: schemaExists }] = await migrateSql`
      select exists(select 1 from information_schema.schemata where schema_name = 'softlab') as exists`
    if (!schemaExists) {
      await migrateSql.unsafe(readFileSync(migrationPath, 'utf8'))
    }
    const migrationsDir = path.dirname(migrationPath)
    for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql') && f !== path.basename(migrationPath)).sort()) {
      await migrateSql.unsafe(readFileSync(path.join(migrationsDir, file), 'utf8'))
    }
    const [{ exists: appExists }] = await migrateSql`
      select exists(select 1 from pg_roles where rolname = 'softlab_app') as exists`
    if (!appExists) {
      await migrateSql`create role softlab_app login in role softlab_backend`
    }
    await migrateSql.unsafe(
      `alter role softlab_app with password '${appPassword.replaceAll("'", "''")}'`,
    )
    await migrateSql`update softlab.system_settings set dataset = 'test' where singleton and dataset = 'off'`
  } finally {
    await migrateSql.end()
  }

  const nextEnv = [
    '# Auto-generated local isolated dev configuration (gitignored).',
    `DATABASE_URL=${appUrl}`,
    'DATABASE_CA_PEM=',
    `SUPABASE_URL=${supabaseUrl}`,
    `LOCAL_GOTRUE_URL=${gotrueUrl}`,
    `SUPABASE_PUBLISHABLE_KEY=${publishableKey}`,
    'APP_ORIGIN=http://127.0.0.1:5173',
    `RATE_LIMIT_SECRET=${rateLimitSecret}`,
    'ANALYTICS_MODE=test',
    `ANALYTICS_CAMPAIGNS=${existingEnv.ANALYTICS_CAMPAIGNS || ''}`,
    `ANALYTICS_REFERRERS=${existingEnv.ANALYTICS_REFERRERS || ''}`,
    '',
  ].join('\n')
  writeFileSync(envPath, nextEnv, { mode: 0o600 })

  const nextOps = [
    '# Local Docker Postgres/GoTrue helper secrets (gitignored, never commit or deploy).',
    `LOCAL_PG_OWNER_URL=${ownerUrl}`,
    `LOCAL_PG_OWNER_PASSWORD=${ownerPassword}`,
    `LOCAL_PG_APP_PASSWORD=${appPassword}`,
    `LOCAL_JWT_SECRET=${jwtSecret}`,
    `LOCAL_GOTRUE_URL=${gotrueUrl}`,
    '',
  ].join('\n')
  writeFileSync(opsPath, nextOps, { mode: 0o600 })

  return { managed: true, env: parseEnvFile(envPath), ops: parseEnvFile(opsPath) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  ensureLocalStack({ forceManaged: process.argv.includes('--init') })
    .then((res) => {
      console.log(
        res.managed
          ? 'Softlab local PostgreSQL (:54329) and Supabase GoTrue (:54328) are ready.'
          : 'Using existing .env.local configuration.',
      )
    })
    .catch((err) => {
      console.error(err.message)
      process.exit(1)
    })
}
