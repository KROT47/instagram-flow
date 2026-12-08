import type { InstagramEvent } from '@my/api'
import type { FastifyPluginAsync } from 'fastify'
import { receiveWebhook } from './receiveWebhook'
import { verifyWebhook } from './verifyWebhook'

interface InstagramRoutesOptions {
  appSecret: string
  verifyToken: string
  acceptEvent: (event: InstagramEvent) => Promise<void>
}

export const instagramRoutes: FastifyPluginAsync<InstagramRoutesOptions> = async (app, options) => {
  app.register(verifyWebhook, { verifyToken: options.verifyToken })
  app.register(receiveWebhook, { appSecret: options.appSecret, acceptEvent: options.acceptEvent })
}
