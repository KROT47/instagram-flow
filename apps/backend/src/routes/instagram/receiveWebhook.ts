import { normalizeWebhook, verifyWebhookSignature } from '@my/api'
import type { InstagramEvent } from '@my/api'
import type { FastifyPluginAsync } from 'fastify'

interface ReceiveWebhookOptions {
  appSecret: string
  acceptEvent: (event: InstagramEvent) => Promise<void>
}

export const receiveWebhook: FastifyPluginAsync<ReceiveWebhookOptions> = async (app, { appSecret, acceptEvent }) => {
  app.removeContentTypeParser('application/json')
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) => {
    done(null, body)
  })

  app.post<{ Body: Buffer }>('/', { prefixTrailingSlash: 'no-slash' }, async (request, reply) => {
    const signature = request.headers['x-hub-signature-256']
    if (!Buffer.isBuffer(request.body) || typeof signature !== 'string' ||
        !verifyWebhookSignature(request.body, signature, appSecret)) {
      return reply.code(401).send()
    }

    let body: unknown
    try {
      body = JSON.parse(request.body.toString('utf8'))
    } catch {
      return reply.code(400).send()
    }

    const events = normalizeWebhook(body)
    if (!events) {
      return reply.code(400).send()
    }

    try {
      for (const event of events) {
        await acceptEvent(event)
      }
    } catch (error) {
      request.log.error({ errorType: error instanceof Error ? error.name : 'Unknown' }, 'Instagram webhook acceptance failed')
      return reply.code(503).send()
    }

    return reply.code(200).send()
  })
}
