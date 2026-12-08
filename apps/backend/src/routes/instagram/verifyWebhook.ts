import { createHash, timingSafeEqual } from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'

const verificationQuery = z.object({
  'hub.mode': z.literal('subscribe'),
  'hub.challenge': z.string().min(1),
  'hub.verify_token': z.string(),
})

export const verifyWebhook: FastifyPluginAsync<{ verifyToken: string }> = async (app, { verifyToken }) => {
  const expected = createHash('sha256').update(verifyToken).digest()

  app.get('/', { prefixTrailingSlash: 'no-slash' }, async (request, reply) => {
    const query = verificationQuery.safeParse(request.query)
    if (!query.success) {
      return reply.code(403).send()
    }

    const supplied = createHash('sha256').update(query.data['hub.verify_token']).digest()
    if (!timingSafeEqual(supplied, expected)) {
      return reply.code(403).send()
    }

    return reply.type('text/plain').send(query.data['hub.challenge'])
  })
}
