import { createHmac } from 'node:crypto'
import { createApp } from '../../app'

const secret = 'test-app-secret'
const time = 1_765_219_200_000
const payload = JSON.stringify({ object: 'instagram', entry: [{
  id: 'shop-ig', time: time / 1000,
  changes: [{ field: 'comments', value: {
    comment_id: 'comment-1', from: { id: 'alex' }, media: { id: 'post-42' }, text: 'pricing',
  } }],
  messaging: [{
    sender: { id: 'alex' }, recipient: { id: 'shop-ig' }, timestamp: time,
    message: { mid: 'dm-1', text: 'alex@example.com', reply_to: { mid: 'prompt-1' } },
  }],
}] })
const signature = `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`

test('authenticates the original bytes and dispatches supported events', async () => {
  const acceptEvent = jest.fn()
  const app = createApp({ automation: { acceptEvent }, appSecret: secret, verifyToken: 'token' })
  const headers = { 'content-type': 'application/json', 'x-hub-signature-256': signature }

  try {
    const altered = await app.inject({ method: 'POST', url: '/webhooks/instagram', headers, payload: `${payload}\n` })
    expect(altered.statusCode).toBe(401)
    expect(acceptEvent).not.toHaveBeenCalled()

    const signed = await app.inject({ method: 'POST', url: '/webhooks/instagram', headers, payload })
    expect(signed.statusCode).toBe(200)
    expect(acceptEvent.mock.calls).toEqual([
      [expect.objectContaining({ kind: 'COMMENT', commentId: 'comment-1', occurredAt: new Date(time) })],
      [expect.objectContaining({ kind: 'DM', messageId: 'dm-1', replyToMid: 'prompt-1' })],
    ])
  } finally {
    await app.close()
  }
})
