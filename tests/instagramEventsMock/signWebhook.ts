import { createHmac } from 'node:crypto'

export function signWebhook(body: string, secret: string) {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
}
