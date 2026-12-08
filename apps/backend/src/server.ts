import { createAutomation, createDatabase, createInstagramClient, createLogger, getPgBoss } from '@my/api'
import { config, readEnvironment, validateConfig } from '@my/config'
import { createApp } from './app'

async function startServer(): Promise<void> {
  const env = readEnvironment()
  validateConfig(config.flows)

  const logger = createLogger()
  const prisma = createDatabase(env.DATABASE_URL)
  const boss = getPgBoss(env.DATABASE_URL)
  const instagram = createInstagramClient({
    version: env.INSTAGRAM_GRAPH_VERSION,
    resolveToken: tokenRef => process.env[tokenRef],
  })
  const automation = createAutomation({ prisma, boss, flows: config.flows, instagram, logger })
  const app = createApp({
    automation, appSecret: env.INSTAGRAM_APP_SECRET, verifyToken: env.INSTAGRAM_VERIFY_TOKEN, logger,
  })

  let closing: Promise<void> | undefined
  const close = () => {
    closing ??= app.close().finally(() => prisma.$disconnect())
    return closing
  }
  const shutdown = () => {
    void close().catch(() => {
      logger.error('Backend shutdown failed')
      process.exitCode = 1
    })
  }

  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)

  try {
    await app.listen({ host: '0.0.0.0', port: env.BACKEND_PORT })
  } catch (error) {
    logger.error({ errorType: error instanceof Error ? error.name : 'Unknown' }, 'Backend startup failed')
    process.exitCode = 1
    await close()
  }
}

void startServer().catch(error => {
  createLogger().error({ errorType: error instanceof Error ? error.name : 'Unknown' }, 'Could not initialize the backend')
  process.exitCode = 1
})
