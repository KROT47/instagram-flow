import { normalizeWebhook } from './normalizeWebhook'

const time = 1_765_219_200_000
const incoming = {
  sender: { id: 'alex' }, recipient: { id: 'shop-ig' }, timestamp: time,
  message: { mid: 'message-1', reply_to: { mid: 'prompt-1' }, attachments: [{ type: 'image' }] },
}

test('normalizes a batch and ignores echoes, other recipients and unrelated events', () => {
  expect(normalizeWebhook([{
    object: 'instagram', entry: [{ id: 'invalid', time: 'invalid' }, {
      id: 'shop-ig', time: time / 1000,
      changes: [
        { field: 'mentions', value: {} },
        { field: 'comments', value: { id: 'own', from: { id: 'shop-ig' }, media: { id: 'post' } } },
        { field: 'comments', value: { comment_id: 'comment', from: { id: 'alex' }, media: { id: 'post' }, text: 'pricing' } },
      ],
      messaging: [
        { ...incoming, recipient: { id: 'other-account' } },
        { ...incoming, message: { mid: 'echo', is_echo: true } },
        { ...incoming, message: { mid: 'deleted', is_deleted: true } },
        { sender: incoming.sender, recipient: incoming.recipient, timestamp: time, reaction: { mid: 'seen' } },
        incoming,
      ],
    }],
  }])).toEqual([
    { kind: 'COMMENT', accountId: 'shop-ig', senderId: 'alex', commentId: 'comment', postId: 'post', text: 'pricing', occurredAt: new Date(time) },
    { kind: 'DM', accountId: 'shop-ig', senderId: 'alex', messageId: 'message-1', replyToMid: 'prompt-1', occurredAt: new Date(time) },
  ])
})

test('rejects an invalid envelope', () => {
  expect(normalizeWebhook({ object: 'instagram', entry: 'invalid' })).toBeNull()
})
