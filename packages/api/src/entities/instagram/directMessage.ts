import { z } from 'zod'

export const instagramDirectMessageSchema = z.object({
  accountId: z.string().min(1),
  messageId: z.string().min(1),
  senderId: z.string().min(1),
  text: z.string().optional(),
  replyToMid: z.string().min(1).optional(),
  occurredAt: z.date(),
})

export type InstagramDirectMessage = z.infer<typeof instagramDirectMessageSchema>
