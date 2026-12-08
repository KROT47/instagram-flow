// Open the operator runtime without starting any job workers.
// Imported by the run-review commands from the repository root.
//   pnpm runs:list-paused
export async function connect() {
  const url = process.env.DATABASE_URL
  if (!url) {
    throw new Error('Set DOCKER_DATABASE_URL in the selected deploy profile or export DATABASE_URL for a host connection.')
  }

  const { createAutomation, createDatabase, ensureQueues, getPgBoss } = await import('@my/api')
  const { config } = await import('@my/config')
  const prisma = createDatabase(url)
  const boss = getPgBoss(url)
  const automation = createAutomation({
    prisma,
    boss,
    flows: config.flows,
    instagram: {
      async send() {
        throw new Error('Only workers send Instagram messages.')
      },
    },
  })
  const close = async () => {
    try {
      await boss.stop()
    } finally {
      await prisma.$disconnect()
    }
  }

  try {
    await boss.start()
    await ensureQueues(boss)
    return { automation, close }
  } catch (error) {
    await close()
    throw error
  }
}
