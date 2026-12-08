// Reset application and queue schemas after verifying and displaying the local target.
// Run from the repository root with DATABASE_URL set explicitly. Use --yes to confirm unattended local runs.
//   pnpm db:reset
//   pnpm db:reset --yes
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'
import { parseArgs, parseEnv } from 'node:util'

async function main() {
  const { values } = parseArgs({ options: { help: { type: 'boolean' }, yes: { type: 'boolean' } } })
  if (values.help) {
    console.log('Usage: pnpm db:reset [--yes]')
    console.log('Erase and rebuild the public and pgboss schemas in the selected local development database.')
    console.log('Set DATABASE_URL explicitly to a loopback database. Confirm interactively or use --yes.')
    return
  }

  const databaseUrl = requireLocalDatabase()
  const target = new URL(databaseUrl)
  console.log('Erasing and rebuilding public and pgboss in ' + target.hostname + ':' +
    (target.port || '5432') + target.pathname + '. Keep other workers stopped.')
  if (!values.yes) {
    if (!stdin.isTTY) {
      throw new Error('Use --yes to confirm the reset non-interactively.')
    }

    const terminal = createInterface({ input: stdin, output: stdout })
    try {
      const answer = await terminal.question('Type the database name to confirm: ')
      if (answer !== target.pathname.slice(1)) {
        throw new Error('Reset cancelled.')
      }
    } finally {
      terminal.close()
    }
  }

  runPnpm(['build'])
  const { createDatabase } = await import('@my/api')
  const prisma = createDatabase(databaseUrl)
  try {
    await prisma.$transaction([
      prisma.$executeRaw`DROP SCHEMA IF EXISTS "pgboss" CASCADE`,
      prisma.$executeRaw`DROP SCHEMA IF EXISTS "public" CASCADE`,
      prisma.$executeRaw`CREATE SCHEMA "public"`,
    ])
  } finally {
    await prisma.$disconnect()
  }

  runPnpm(['exec', 'prisma', 'migrate', 'deploy'])
  runPnpm(['exec', 'tsx', 'scripts/db/utils/initialize_queues.ts'])
}

function requireLocalDatabase() {
  const selectorFile = existsSync('.env.docker.local') ? '.env.docker.local' : '.env.docker'
  const selector = parseEnv(readFileSync(selectorFile, 'utf8'))
  if (selector.NODE_ENV !== 'development' ||
      (process.env.NODE_ENV && process.env.NODE_ENV !== 'development') ||
      (process.env.APP_ENV && process.env.APP_ENV !== 'development')) {
    throw new Error('Reset requires the development environment.')
  }

  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    throw new Error('Set DATABASE_URL explicitly to the local database you want to reset.')
  }

  let url: URL
  try {
    url = new URL(databaseUrl)
  } catch {
    throw new Error('DATABASE_URL is invalid.')
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      !/^\/instagram_automation(?:_dev|_test)?$/.test(url.pathname) ||
      !['', '?schema=public'].includes(url.search) || url.hash) {
    throw new Error('Reset requires a loopback PostgreSQL URL for instagram_automation, ' +
      'instagram_automation_dev, or instagram_automation_test, with the public schema.')
  }

  return databaseUrl
}

function runPnpm(args: string[]) {
  const result = spawnSync('pnpm', args, { stdio: 'inherit' })
  if (result.error || result.status !== 0) {
    throw new Error('pnpm ' + args.join(' ') + ' failed.')
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Database reset failed.')
  process.exitCode = 1
})
