import { createHmac, timingSafeEqual } from 'node:crypto'

export function verifyWebhookSignature(body: Buffer, header: string | undefined, secret: string): boolean {
  const match = /^sha256=([a-f\d]{64})$/i.exec(header ?? '')

  if (!match) {
    return false
  }

  const digest = createHmac('sha256', secret).update(body).digest()
  return timingSafeEqual(digest, Buffer.from(match[1], 'hex'))
}
