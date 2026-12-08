import { z } from 'zod'

export const instagramCommentSchema = z.object({
  accountId: z.string().min(1),
  postId: z.string().min(1),
  commentId: z.string().min(1),
  senderId: z.string().min(1),
  text: z.string(),
  occurredAt: z.date(),
})

export type InstagramComment = z.infer<typeof instagramCommentSchema>
