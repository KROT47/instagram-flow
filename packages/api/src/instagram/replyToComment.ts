export function replyToComment(commentId: string, text: string) {
  return {
    path: `${encodeURIComponent(commentId)}/replies`,
    body: { message: text },
    receiptField: 'id',
  }
}
