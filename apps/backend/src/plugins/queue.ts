import type { FastifyInstance } from 'fastify'

interface QueueLifecycle {
  start?: () => Promise<void>
  stop?: () => Promise<void>
}

export function attachQueueLifecycle(app: FastifyInstance, automation: QueueLifecycle): void {
  app.addHook('onReady', async () => {
    await automation.start?.()
  })

  app.addHook('onClose', async () => {
    await automation.stop?.()
  })
}
