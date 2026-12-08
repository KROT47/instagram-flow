// Create queues after applying the application migrations.
// Run from the repository root with DATABASE_URL set.
//   node --env-file-if-exists=.env.local --import tsx scripts/db/utils/initialize_queues.ts
import { ensureQueues, getPgBoss } from '@my/api'

async function main() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    throw new Error('Set DATABASE_URL in .env.local or the shell.')
  }

  const boss = getPgBoss(databaseUrl)
  try {
    await boss.start()
    await ensureQueues(boss)
    console.log('pg-boss queues are ready.')
  } finally {
    await boss.stop()
  }
}

main().catch(error => {
  console.error('Could not initialize pg-boss queues.', error instanceof Error ? error.message : '')
  process.exitCode = 1
})
