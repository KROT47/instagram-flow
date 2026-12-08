import type { InstagramEvent } from '@my/api'
import fastify, { LogController } from 'fastify'
import type { FastifyBaseLogger } from 'fastify'
import { attachQueueLifecycle } from './plugins/queue'
import { healthRoutes } from './routes/health'
import { instagramRoutes } from './routes/instagram'

interface AppOptions {
  automation: {
    acceptEvent: (event: InstagramEvent) => Promise<void>
    start?: () => Promise<void>
    stop?: () => Promise<void>
  }
  appSecret: string
  verifyToken: string
  logger?: FastifyBaseLogger
}

export function createApp({ automation, appSecret, verifyToken, logger }: AppOptions) {
  const app = fastify({ loggerInstance: logger, logController: new LogController({ disableRequestLogging: true }) })

  attachQueueLifecycle(app, automation)
  app.register(healthRoutes)
  app.register(instagramRoutes, {
    prefix: '/webhooks/instagram',
    appSecret,
    verifyToken,
    acceptEvent: event => automation.acceptEvent(event),
  })

  return app
}
