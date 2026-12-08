export function sendDirectMessage(accountId: string, senderId: string, text: string) {
  return {
    path: `${encodeURIComponent(accountId)}/messages`,
    body: { recipient: { id: senderId }, message: { text } },
    receiptField: 'message_id',
  }
}
