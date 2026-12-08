export function makeDirectMessageEvent(
  accountId: string,
  {
    id = 'message-1',
    senderId = 'customer-1',
    text = 'buyer@example.com',
    replyToMid,
    nonText = false,
    echo = false,
    timestamp = Date.now(),
  }: {
    id?: string
    senderId?: string
    text?: string
    replyToMid?: string
    nonText?: boolean
    echo?: boolean
    timestamp?: number
  } = {},
) {
  return {
    id: accountId,
    time: Math.floor(timestamp / 1000),
    messaging: [{
      sender: { id: echo ? accountId : senderId },
      recipient: { id: echo ? senderId : accountId },
      timestamp,
      message: {
        mid: id,
        ...(nonText
          ? { attachments: [{ type: 'image', payload: { url: 'https://example.com/attachment.png' } }] }
          : { text }),
        ...(replyToMid ? { reply_to: { mid: replyToMid } } : {}),
        ...(echo ? { is_echo: true } : {}),
      },
    }],
  }
}
