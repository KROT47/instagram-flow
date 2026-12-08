export function makeCommentEvent(
  accountId: string,
  {
    id = 'comment-1',
    postId = 'post-1',
    senderId = 'customer-1',
    text = 'Can you send PRICING?',
    timestamp = Date.now(),
  } = {},
) {
  return {
    id: accountId,
    time: Math.floor(timestamp / 1000),
    changes: [{
      field: 'comments',
      value: {
        comment_id: id,
        from: { id: senderId, username: 'test-customer' },
        media: { id: postId, media_product_type: 'FEED' },
        text,
      },
    }],
  }
}
