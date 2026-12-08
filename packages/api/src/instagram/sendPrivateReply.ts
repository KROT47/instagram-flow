export function sendPrivateReply(accountId: string, commentId: string, text: string) {
  return {
    path: `${encodeURIComponent(accountId)}/messages`,
    body: { recipient: { comment_id: commentId }, message: { text } },
    receiptField: 'message_id',
  }
}
