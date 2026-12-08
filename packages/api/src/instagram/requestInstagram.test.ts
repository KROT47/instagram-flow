import { createInstagramClient } from './requestInstagram'
import type { InstagramClient } from './requestInstagram'

const send = { accountId: 'shop', tokenRef: 'TOKEN', recipientId: 'target', text: 'Hello' }
type Mode = Parameters<InstagramClient['send']>[0]['mode']

test.each<[Mode, string, object, object]>([
  ['PRIVATE_COMMENT_REPLY', 'shop/messages', { recipient: { comment_id: 'target' }, message: { text: 'Hello' } }, { message_id: 'receipt' }],
  ['PUBLIC_COMMENT_REPLY', 'target/replies', { message: 'Hello' }, { id: 'receipt' }],
  ['DIRECT_MESSAGE', 'shop/messages', { recipient: { id: 'target' }, message: { text: 'Hello' } }, { message_id: 'receipt' }],
])('sends a %s through the appropriate Meta operation', async (mode, path, body, receipt) => {
  const request = jest.fn().mockResolvedValue(Response.json(receipt))
  const instagram = createInstagramClient({ version: 'v26.0', resolveToken: name => name === 'TOKEN' ? 'secret' : undefined, fetch: request })

  await expect(instagram.send({ ...send, mode })).resolves.toEqual({ status: 'accepted', id: 'receipt' })
  expect(request).toHaveBeenCalledWith(`https://graph.facebook.com/v26.0/${path}`, expect.objectContaining({
    method: 'POST', headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
})

test.each<[string, number, object]>([
  ['retryable', 429, {}],
  ['retryable', 400, { error: { code: 4 } }],
  ['rejected', 400, { error: { code: 190 } }],
  ['uncertain', 502, { error: { is_transient: true } }],
  ['uncertain', 200, {}],
])('classifies %s for an HTTP %i response', async (status, code, body) => {
  const request = jest.fn().mockResolvedValue(Response.json(body, { status: code }))
  const instagram = createInstagramClient({ version: 'v26.0', resolveToken: () => 'secret', fetch: request })

  await expect(instagram.send({ ...send, mode: 'PRIVATE_COMMENT_REPLY' })).resolves.toEqual({ status })
})

test('treats a lost response as uncertain without repeating the API call', async () => {
  const request = jest.fn().mockRejectedValue(new Error('network timeout'))
  const instagram = createInstagramClient({ version: 'v26.0', resolveToken: () => 'secret', fetch: request })

  await expect(instagram.send({ ...send, mode: 'PRIVATE_COMMENT_REPLY' })).resolves.toEqual({ status: 'uncertain' })
  expect(request).toHaveBeenCalledTimes(1)
})
